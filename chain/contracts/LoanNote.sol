// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";


contract LoanNote is ERC721, AccessControl {
    // ---- roles

    bytes32 public constant OPERATOR_ROLE = keccak256("OPERATOR_ROLE");


    // ---- types

    enum Status {
        Approved,
        Funded,
        Closed,
        Cancelled
    }

    enum CloseReason {
        Repaid,
        Refinanced
    }

    struct Loan {
        bytes32 applicationRef;  // keccak256(Firestore loan_application_id)
        bytes32 borrowerRef;     // keccak256(salt + borrower uid); never personal data
        bytes32 auditHash;       // SHA-256 of the decision snapshot; equals the docHash of the "Approved" record in AuditRegistry
        uint256 principal;       // euro cents: 300 000.00 EUR = 30_000_000
        uint32  aprBps;          // basis points: 4.25% = 425
        uint16  termMonths;      // 30 years = 360
        Status  status;
        uint64  approvedAt;      // unix seconds
        uint64  fundedAt;        // unix seconds; 0 until funded
        uint64  closedAt;        // unix seconds; 0 until closed or cancelled
    }


    // ----- storage

    uint256 private _nextId = 1;
    mapping(uint256 loanId => Loan) private _loans;
    mapping(bytes32 applicationRef => uint256 loanId) public loanIdOf;


    // ---- events

    event LoanMinted(
        uint256 indexed loanId,
        bytes32 indexed applicationRef,
        address indexed holder,
        uint256 principal,
        uint32 aprBps,
        uint16 termMonths,
        bytes32 auditHash
    );
    event LoanFunded(uint256 indexed loanId, bytes32 disbursementRef);
    event LoanCancelled(uint256 indexed loanId);
    event LoanClosed(uint256 indexed loanId, CloseReason reason);

    // ---- errors

    error ZeroAddress();                                             // A zero address was passed where a real account is required.
    error EmptyReference();                                          // A required reference or hash is empty (all zeros).
    error InvalidTerms();                                            // Principal, rate or term is zero.
    error AlreadyMinted(bytes32 applicationRef, uint256 loanId);     // A loan note already exists for this application.
    error InvalidTransition(uint256 loanId, Status from, Status to); // The requested status change is not allowed by the lifecycle.


    // ---- constructor

    constructor(address admin, address operator) ERC721("Agentic Lender Loan Note", "ALN") {
        // A role given to address(0) can never be used or managed: nobody owns its key.
        if (admin == address(0) || operator == address(0)) revert ZeroAddress();

        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(OPERATOR_ROLE, operator);
    }


    // ---- mint

    function mintLoan(
        address holder,
        bytes32 applicationRef,
        bytes32 borrowerRef,
        bytes32 auditHash,
        uint256 principal,
        uint32  aprBps,
        uint16  termMonths
    ) external onlyRole(OPERATOR_ROLE) returns (uint256 loanId) {
        // Checks
        if (applicationRef == bytes32(0) || borrowerRef == bytes32(0) || auditHash == bytes32(0)) {
            revert EmptyReference();
        }
        if (principal == 0 || aprBps == 0 || termMonths == 0) revert InvalidTerms();

        // Protects against a duplicate note, e.g. when AL-Core retries after a timeout.
        uint256 existing = loanIdOf[applicationRef];
        if (existing != 0) revert AlreadyMinted(applicationRef, existing);

        // Effects
        loanId = _nextId++;
        _loans[loanId] = Loan({
            applicationRef: applicationRef,
            borrowerRef:    borrowerRef,
            auditHash:      auditHash,
            principal:      principal,
            aprBps:         aprBps,
            termMonths:     termMonths,
            status:         Status.Approved,
            approvedAt:     uint64(block.timestamp),
            fundedAt:       0,
            closedAt:       0
        });
        loanIdOf[applicationRef] = loanId;

        // Interactions: state is fully written before _safeMint may call an external
        // receiver (checks-effects-interactions), so a reentrant mint hits AlreadyMinted.
        // _safeMint also reverts if holder is the zero address.
        _safeMint(holder, loanId);

        emit LoanMinted(loanId, applicationRef, holder, principal, aprBps, termMonths, auditHash);
    }


    // ---- lifecycle

    function markFunded(uint256 loanId, bytes32 disbursementRef)
        external onlyRole(OPERATOR_ROLE)
    {
        if (disbursementRef == bytes32(0)) revert EmptyReference();

        Loan storage loan = _existing(loanId);
        if (loan.status != Status.Approved) {
            revert InvalidTransition(loanId, loan.status, Status.Funded);
        }

        loan.status   = Status.Funded;
        loan.fundedAt = uint64(block.timestamp);

        emit LoanFunded(loanId, disbursementRef);
    }

    function cancelLoan(uint256 loanId) external onlyRole(OPERATOR_ROLE) {
        Loan storage loan = _existing(loanId);
        if (loan.status != Status.Approved) {
            revert InvalidTransition(loanId, loan.status, Status.Cancelled);
        }

        loan.status   = Status.Cancelled;
        loan.closedAt = uint64(block.timestamp);

        emit LoanCancelled(loanId);
    }

    function closeLoan(uint256 loanId, CloseReason reason) external onlyRole(OPERATOR_ROLE) {
        Loan storage loan = _existing(loanId);
        if (loan.status != Status.Funded) {
            revert InvalidTransition(loanId, loan.status, Status.Closed);
        }

        loan.status   = Status.Closed;
        loan.closedAt = uint64(block.timestamp);

        emit LoanClosed(loanId, reason);
    }


    // ---- views

    function getLoan(uint256 loanId) external view returns (Loan memory) {
        return _existing(loanId);
    }


    // ---- internal

    function _existing(uint256 loanId) private view returns (Loan storage) {
        _requireOwned(loanId);
        return _loans[loanId];
    }

    function supportsInterface(bytes4 interfaceId) public view override(ERC721, AccessControl) returns (bool) {
        return super.supportsInterface(interfaceId);
    }
}

