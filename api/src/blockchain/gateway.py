"""Web3.py adapter for `LedgerGatewayPort`.

Signs every transaction with the AL-Core wallet (CHAIN_OPERATOR_PRIVATE_KEY) and talks to the
node at CHAIN_RPC_URL. Contract addresses and ABIs come from the deployment file exported by
chain/scripts/export-deployment.ts, so they never have to be copied by hand.

Written for web3.py v7 (AsyncWeb3). One wallet has one nonce sequence, so transactions are
sent strictly one after another (`_tx_lock`); reads are not serialized.
"""

import asyncio
import datetime
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import aiohttp
from eth_abi import decode as abi_decode
from eth_abi.exceptions import DecodingError
from eth_account import Account
from eth_utils import keccak
from pydantic import BaseModel
from web3 import AsyncHTTPProvider, AsyncWeb3
from web3.exceptions import (
    ContractCustomError,
    ContractLogicError,
    TimeExhausted,
    Web3Exception,
)
from web3.logs import DISCARD
from web3.middleware import ExtraDataToPOAMiddleware

from src.blockchain.enums import AuditEventType, CloseReason, LoanNoteStatus
from src.blockchain.exceptions import (
    ContractRevertedError,
    LedgerUnavailableError,
    TransactionFailedError,
)
from src.blockchain.hashing import from_hex, to_hex
from src.blockchain.models import ChainTxModel, DeploymentModel, OnChainRecordModel

_RECORDER_ROLE = keccak(text="RECORDER_ROLE")
_OPERATOR_ROLE = keccak(text="OPERATOR_ROLE")

# index of `status` in the LoanNote.Loan struct returned by getLoan()
_LOAN_STATUS_FIELD = 6

# network problems: the node could not be reached at all
_NETWORK_ERRORS = (aiohttp.ClientError, OSError, TimeoutError)


class LedgerStatusModel(BaseModel):
    """What AL-Core can see of the blockchain right now (for /health/dependencies)."""

    node: str
    reachable: bool = False
    chain_id: int | None = None
    expected_chain_id: int
    operator_address: str
    operator_balance_wei: int | None = None
    recorder_role: bool = False
    operator_role: bool = False
    error: str | None = None

    @property
    def ok(self) -> bool:
        return self.reachable and self.error is None


def load_deployment(path: str) -> DeploymentModel:
    """Reads `deployment.<chainId>.json` exported by the chain project."""
    return DeploymentModel.model_validate_json(Path(path).read_text(encoding="utf-8"))


def _error_selectors(*abis: list[dict[str, Any]]) -> dict[bytes, tuple[str, list[str]]]:
    """Maps the 4-byte selector of every custom error in the ABIs to its name and arg types.

    A custom error is returned by the node as selector + ABI-encoded args; this table lets
    us turn `0x6697b232...` back into `AccessControlUnauthorizedAccount(account, role)`.
    """
    selectors: dict[bytes, tuple[str, list[str]]] = {}
    for abi in abis:
        for item in abi:
            if item.get("type") != "error":
                continue
            types = [arg["type"] for arg in item.get("inputs", [])]
            signature = f"{item['name']}({','.join(types)})"
            selectors[keccak(text=signature)[:4]] = (item["name"], types)
    return selectors


class Web3LedgerGateway:
    """Adapter for `LedgerGatewayPort` built on web3.py."""

    def __init__(
        self,
        rpc_url: str,
        deployment: DeploymentModel,
        operator_private_key: str,
        *,
        tx_timeout: float = 120.0,
        provider: AsyncHTTPProvider | None = None,  # tests may pass their own provider
    ) -> None:
        self._node = (
            urlsplit(rpc_url).netloc or rpc_url
        )  # never expose an API key in the path
        self._deployment = deployment
        self._tx_timeout = tx_timeout

        self._w3 = AsyncWeb3(provider or AsyncHTTPProvider(rpc_url))
        # Polygon PoS puts more than 32 bytes into a block's extraData; without this middleware
        # web3.py refuses to read blocks, which it needs to estimate fees. Harmless elsewhere.
        self._w3.middleware_onion.inject(ExtraDataToPOAMiddleware, layer=0)

        self._account = Account.from_key(operator_private_key)

        self._registry = self._w3.eth.contract(
            address=AsyncWeb3.to_checksum_address(deployment.registry.address),
            abi=deployment.registry.abi,
        )
        self._note = self._w3.eth.contract(
            address=AsyncWeb3.to_checksum_address(deployment.loan_note.address),
            abi=deployment.loan_note.abi,
        )
        self._errors = _error_selectors(
            deployment.registry.abi, deployment.loan_note.abi
        )

        self._tx_lock = asyncio.Lock()

    # ------------------------------------------------------------------ properties

    @property
    def chain_id(self) -> int:
        return self._deployment.chain_id

    @property
    def registry_address(self) -> str:
        return self._registry.address

    @property
    def loan_note_address(self) -> str:
        return self._note.address

    @property
    def operator_address(self) -> str:
        return self._account.address

    # ---------------------------------------------------------------- AuditRegistry

    async def record(
        self,
        application_ref: bytes,
        event: AuditEventType,
        doc_hash: bytes,
        actor_ref: bytes,
    ) -> tuple[int, ChainTxModel]:
        receipt = await self._transact(
            self._registry.functions.record(
                application_ref, int(event), doc_hash, actor_ref
            ),
            "AuditRegistry.record",
        )
        # a transaction returns nothing to its sender: the new index comes from the event
        logs = self._registry.events.Recorded().process_receipt(receipt, errors=DISCARD)
        return int(logs[0]["args"]["index"]), self._tx_model(receipt)

    async def record_count(self, application_ref: bytes) -> int:
        return int(
            await self._call(
                self._registry.functions.recordCount(application_ref),
                "AuditRegistry.recordCount",
            )
        )

    async def get_record(
        self, application_ref: bytes, index: int
    ) -> OnChainRecordModel:
        doc_hash, actor_ref, event_type, timestamp = await self._call(
            self._registry.functions.getRecord(application_ref, index),
            "AuditRegistry.getRecord",
        )
        return OnChainRecordModel(
            doc_hash=bytes(doc_hash),
            actor_ref=bytes(actor_ref),
            event_type=AuditEventType(event_type),
            timestamp=datetime.datetime.fromtimestamp(timestamp, datetime.UTC),
        )

    async def verify(self, application_ref: bytes, index: int, doc_hash: bytes) -> bool:
        return bool(
            await self._call(
                self._registry.functions.verify(application_ref, index, doc_hash),
                "AuditRegistry.verify",
            )
        )

    # --------------------------------------------------------------------- LoanNote

    async def mint_loan(
        self,
        *,
        holder: str,
        application_ref: bytes,
        borrower_ref: bytes,
        audit_hash: bytes,
        principal_cents: int,
        apr_bps: int,
        term_months: int,
    ) -> tuple[int, ChainTxModel]:
        receipt = await self._transact(
            self._note.functions.mintLoan(
                AsyncWeb3.to_checksum_address(holder),
                application_ref,
                borrower_ref,
                audit_hash,
                principal_cents,
                apr_bps,
                term_months,
            ),
            "LoanNote.mintLoan",
        )
        # the receipt also holds the ERC-721 Transfer event; DISCARD skips it
        logs = self._note.events.LoanMinted().process_receipt(receipt, errors=DISCARD)
        return int(logs[0]["args"]["loanId"]), self._tx_model(receipt)

    async def mark_funded(self, loan_id: int, disbursement_ref: bytes) -> ChainTxModel:
        receipt = await self._transact(
            self._note.functions.markFunded(loan_id, disbursement_ref),
            "LoanNote.markFunded",
        )
        return self._tx_model(receipt)

    async def cancel_loan(self, loan_id: int) -> ChainTxModel:
        receipt = await self._transact(
            self._note.functions.cancelLoan(loan_id), "LoanNote.cancelLoan"
        )
        return self._tx_model(receipt)

    async def close_loan(self, loan_id: int, reason: CloseReason) -> ChainTxModel:
        receipt = await self._transact(
            self._note.functions.closeLoan(loan_id, int(reason)), "LoanNote.closeLoan"
        )
        return self._tx_model(receipt)

    async def loan_id_of(self, application_ref: bytes) -> int:
        return int(
            await self._call(
                self._note.functions.loanIdOf(application_ref), "LoanNote.loanIdOf"
            )
        )

    async def loan_status(self, loan_id: int) -> LoanNoteStatus:
        loan = await self._call(
            self._note.functions.getLoan(loan_id), "LoanNote.getLoan"
        )
        return LoanNoteStatus(loan[_LOAN_STATUS_FIELD])

    # ----------------------------------------------------------------------- health

    async def status(self) -> LedgerStatusModel:
        """Node, chain, roles and gas balance in one go. Never raises."""
        result = LedgerStatusModel(
            node=self._node,
            expected_chain_id=self.chain_id,
            operator_address=self.operator_address,
        )
        try:
            result.chain_id = await self._w3.eth.chain_id
            result.reachable = True
            result.operator_balance_wei = await self._w3.eth.get_balance(
                self.operator_address
            )
            result.recorder_role = await self._registry.functions.hasRole(
                _RECORDER_ROLE, self.operator_address
            ).call()
            result.operator_role = await self._note.functions.hasRole(
                _OPERATOR_ROLE, self.operator_address
            ).call()

            if result.chain_id != result.expected_chain_id:
                result.error = (
                    f"node is on chain {result.chain_id}, deployment file is for "
                    f"{result.expected_chain_id} (CHAIN_RPC_URL / CHAIN_DEPLOYMENT_FILE differ)"
                )
            elif not (result.recorder_role and result.operator_role):
                result.error = "AL-Core wallet lacks RECORDER_ROLE and/or OPERATOR_ROLE"
            elif result.operator_balance_wei == 0:
                result.error = "AL-Core wallet has no funds to pay for gas"
        except Exception as exc:  # noqa: BLE001 - a health check must never raise
            result.error = (
                f"{type(exc).__name__}: {exc}" if str(exc) else type(exc).__name__
            )
        return result

    # --------------------------------------------------------------------- internal

    async def _call(self, function: Any, label: str) -> Any:
        """Free read-only call."""
        try:
            return await function.call()
        except ContractCustomError as exc:
            raise self._decode_revert(label, exc) from exc
        except ContractLogicError as exc:
            raise ContractRevertedError(label, exc.message or str(exc)) from exc
        except _NETWORK_ERRORS as exc:
            raise LedgerUnavailableError(f"{type(exc).__name__}: {exc}") from exc

    async def _transact(self, function: Any, label: str) -> Any:
        """Builds, signs and sends one transaction; returns the receipt of a successful one."""
        async with self._tx_lock:
            try:
                nonce = await self._w3.eth.get_transaction_count(
                    self.operator_address, "pending"
                )
                # build_transaction runs eth_estimateGas, i.e. simulates the call first:
                # a revert is caught here, before anything is sent or paid for
                tx = await function.build_transaction(
                    {"from": self.operator_address, "nonce": nonce}
                )
            except ContractCustomError as exc:
                raise self._decode_revert(label, exc) from exc
            except ContractLogicError as exc:
                raise ContractRevertedError(label, exc.message or str(exc)) from exc
            except _NETWORK_ERRORS as exc:
                raise LedgerUnavailableError(f"{type(exc).__name__}: {exc}") from exc
            except Web3Exception as exc:  # e.g. insufficient funds to pay for gas
                raise TransactionFailedError("(not sent)", str(exc)) from exc

            signed = self._account.sign_transaction(
                tx
            )  # local: the key never leaves AL-Core
            tx_hash = to_hex(signed.hash)

            try:
                await self._w3.eth.send_raw_transaction(signed.raw_transaction)
            except _NETWORK_ERRORS as exc:
                raise LedgerUnavailableError(f"{type(exc).__name__}: {exc}") from exc
            except Web3Exception as exc:  # e.g. insufficient funds, nonce too low
                raise TransactionFailedError(tx_hash, str(exc)) from exc

            try:
                receipt = await self._w3.eth.wait_for_transaction_receipt(
                    signed.hash, timeout=self._tx_timeout
                )
            except TimeExhausted as exc:
                raise TransactionFailedError(
                    tx_hash,
                    f"not mined within {self._tx_timeout:.0f}s (it may still be pending)",
                ) from exc

        if receipt["status"] != 1:
            raise TransactionFailedError(tx_hash, "reverted on-chain")
        return receipt

    def _decode_revert(
        self, label: str, exc: ContractCustomError
    ) -> ContractRevertedError:
        """Turns raw revert data into the custom error name and its arguments."""
        data = getattr(exc, "data", None)
        if not isinstance(data, str):
            data = exc.args[0] if exc.args else ""
        raw = from_hex(data) if isinstance(data, str) and data.startswith("0x") else b""

        known = self._errors.get(raw[:4])
        if known is None:
            return ContractRevertedError(label, f"unknown error {to_hex(raw[:4])}")

        name, types = known
        try:
            values = abi_decode(types, raw[4:])
        except DecodingError, ValueError, OverflowError:
            values = ()
        args = tuple(to_hex(v) if isinstance(v, bytes) else v for v in values)
        if name.startswith("AccessControl"):
            # not the caller's fault: AL-Core's wallet is missing a role (deployment or admin issue)
            return LedgerUnavailableError(
                f"{label} refused: the AL-Core wallet lacks the role ({name})"
            )
        return ContractRevertedError(label, name, args)

    @staticmethod
    def _tx_model(receipt: Any) -> ChainTxModel:
        return ChainTxModel(
            tx_hash=to_hex(receipt["transactionHash"]),
            block_number=int(receipt["blockNumber"]),
            gas_used=int(receipt["gasUsed"]),
        )
