import { expect } from "chai";
import { network } from "hardhat";

// In early Hardhat 3 releases this function was called network.connect().
const { ethers, networkHelpers } = await network.create();

// Must mirror LoanNote.Status and LoanNote.CloseReason.
const Status = { Approved: 0n, Funded: 1n, Closed: 2n, Cancelled: 3n };
const CloseReason = { Repaid: 0n, Refinanced: 1n };

const appRef = ethers.id("loan-application-123");
const borrowerRef = ethers.id("salt:borrower-uid");
const auditHash = ethers.sha256(ethers.toUtf8Bytes('{"decision":"Approved"}'));
const disbursementRef = ethers.sha256(ethers.toUtf8Bytes('{"transfer":"confirmation-001"}'));

const PRINCIPAL = 30_000_000n; // 300 000.00 EUR in cents
const APR_BPS = 425;           // 4.25%
const TERM_MONTHS = 360;       // 30 years

describe("LoanNote", function () {
  async function deployFixture() {
    const [admin, core, bank, stranger] = await ethers.getSigners();
    const note = await ethers.deployContract("LoanNote", [admin.address, core.address]);

    // mints a note for `ref` to the bank, signed by AL-Core
    const mint = (ref: string = appRef) =>
      note.connect(core).mintLoan(bank.address, ref, borrowerRef, auditHash, PRINCIPAL, APR_BPS, TERM_MONTHS);

    return { note, admin, core, bank, stranger, mint };
  }

  async function mintedFixture() {
    const ctx = await deployFixture();
    await ctx.mint();
    return ctx;
  }

  async function fundedFixture() {
    const ctx = await mintedFixture();
    await ctx.note.connect(ctx.core).markFunded(1n, disbursementRef);
    return ctx;
  }

  describe("deployment", function () {
    it("sets name, symbol and roles", async function () {
      const { note, admin, core } = await networkHelpers.loadFixture(deployFixture);

      expect(await note.name()).to.equal("Agentic Lender Loan Note");
      expect(await note.symbol()).to.equal("ALN");
      expect(await note.hasRole(await note.DEFAULT_ADMIN_ROLE(), admin.address)).to.equal(true);
      expect(await note.hasRole(await note.OPERATOR_ROLE(), core.address)).to.equal(true);
      expect(await note.hasRole(await note.OPERATOR_ROLE(), admin.address)).to.equal(false);
    });

    it("rejects a zero admin or operator", async function () {
      const [admin] = await ethers.getSigners();
      const factory = await ethers.getContractFactory("LoanNote");

      await expect(factory.deploy(ethers.ZeroAddress, admin.address))
        .to.be.revertedWithCustomError(factory, "ZeroAddress");
      await expect(factory.deploy(admin.address, ethers.ZeroAddress))
        .to.be.revertedWithCustomError(factory, "ZeroAddress");
    });

    it("reports ERC-721 and AccessControl interfaces (ERC-165)", async function () {
      const { note } = await networkHelpers.loadFixture(deployFixture);

      expect(await note.supportsInterface("0x80ac58cd")).to.equal(true);  // IERC721
      expect(await note.supportsInterface("0x5b5e139f")).to.equal(true);  // IERC721Metadata
      expect(await note.supportsInterface("0x7965db0b")).to.equal(true);  // IAccessControl
      expect(await note.supportsInterface("0xffffffff")).to.equal(false); // invalid by ERC-165
    });
  });

  describe("mintLoan", function () {
    it("issues the note to the bank and stores the terms", async function () {
      const { note, bank, mint } = await networkHelpers.loadFixture(deployFixture);

      await expect(mint())
        .to.emit(note, "LoanMinted")
        .withArgs(1n, appRef, bank.address, PRINCIPAL, APR_BPS, TERM_MONTHS, auditHash);

      expect(await note.ownerOf(1n)).to.equal(bank.address);
      expect(await note.balanceOf(bank.address)).to.equal(1n);
      expect(await note.loanIdOf(appRef)).to.equal(1n);

      const loan = await note.getLoan(1n);
      expect(loan.applicationRef).to.equal(appRef);
      expect(loan.borrowerRef).to.equal(borrowerRef);
      expect(loan.auditHash).to.equal(auditHash);
      expect(loan.principal).to.equal(PRINCIPAL);
      expect(loan.aprBps).to.equal(BigInt(APR_BPS));
      expect(loan.termMonths).to.equal(BigInt(TERM_MONTHS));
      expect(loan.status).to.equal(Status.Approved);
      expect(loan.approvedAt).to.be.greaterThan(0n);
      expect(loan.fundedAt).to.equal(0n);
      expect(loan.closedAt).to.equal(0n);
    });

    it("numbers notes 1, 2, 3 ... per application", async function () {
      const { note, mint } = await networkHelpers.loadFixture(deployFixture);
      const secondRef = ethers.id("loan-application-456");

      await mint();
      await mint(secondRef);

      expect(await note.loanIdOf(appRef)).to.equal(1n);
      expect(await note.loanIdOf(secondRef)).to.equal(2n);
      expect(await note.loanIdOf(ethers.id("never-minted"))).to.equal(0n);
    });

    it("refuses a second note for the same application", async function () {
      const { note, mint } = await networkHelpers.loadFixture(mintedFixture);

      await expect(mint())
        .to.be.revertedWithCustomError(note, "AlreadyMinted")
        .withArgs(appRef, 1n);
    });

    it("rejects empty references", async function () {
      const { note, core, bank } = await networkHelpers.loadFixture(deployFixture);
      const zero = ethers.ZeroHash;

      for (const [app, borrower, audit] of [
        [zero, borrowerRef, auditHash],
        [appRef, zero, auditHash],
        [appRef, borrowerRef, zero],
      ]) {
        await expect(note.connect(core).mintLoan(bank.address, app, borrower, audit, PRINCIPAL, APR_BPS, TERM_MONTHS))
          .to.be.revertedWithCustomError(note, "EmptyReference");
      }
    });

    it("rejects zero principal, rate or term", async function () {
      const { note, core, bank } = await networkHelpers.loadFixture(deployFixture);

      for (const [principal, apr, term] of [
        [0n, APR_BPS, TERM_MONTHS],
        [PRINCIPAL, 0, TERM_MONTHS],
        [PRINCIPAL, APR_BPS, 0],
      ]) {
        await expect(note.connect(core).mintLoan(bank.address, appRef, borrowerRef, auditHash, principal, apr, term))
          .to.be.revertedWithCustomError(note, "InvalidTerms");
      }
    });

    it("rejects the zero address as holder", async function () {
      const { note, core } = await networkHelpers.loadFixture(deployFixture);

      await expect(note.connect(core).mintLoan(ethers.ZeroAddress, appRef, borrowerRef, auditHash, PRINCIPAL, APR_BPS, TERM_MONTHS))
        .to.be.revertedWithCustomError(note, "ERC721InvalidReceiver")
        .withArgs(ethers.ZeroAddress);
    });

    it("only the operator can mint", async function () {
      const { note, admin, stranger, bank } = await networkHelpers.loadFixture(deployFixture);
      const role = await note.OPERATOR_ROLE();

      for (const signer of [stranger, admin]) {
        await expect(note.connect(signer).mintLoan(bank.address, appRef, borrowerRef, auditHash, PRINCIPAL, APR_BPS, TERM_MONTHS))
          .to.be.revertedWithCustomError(note, "AccessControlUnauthorizedAccount")
          .withArgs(signer.address, role);
      }
    });
  });

  describe("lifecycle", function () {
    it("Approved -> Funded", async function () {
      const { note, core } = await networkHelpers.loadFixture(mintedFixture);

      await expect(note.connect(core).markFunded(1n, disbursementRef))
        .to.emit(note, "LoanFunded")
        .withArgs(1n, disbursementRef);

      const loan = await note.getLoan(1n);
      expect(loan.status).to.equal(Status.Funded);
      expect(loan.fundedAt).to.be.greaterThan(0n);
    });

    it("Funded -> Closed", async function () {
      const { note, core } = await networkHelpers.loadFixture(fundedFixture);

      await expect(note.connect(core).closeLoan(1n, CloseReason.Refinanced))
        .to.emit(note, "LoanClosed")
        .withArgs(1n, CloseReason.Refinanced);

      const loan = await note.getLoan(1n);
      expect(loan.status).to.equal(Status.Closed);
      expect(loan.closedAt).to.be.greaterThan(0n);
    });

    it("Approved -> Cancelled", async function () {
      const { note, core } = await networkHelpers.loadFixture(mintedFixture);

      await expect(note.connect(core).cancelLoan(1n))
        .to.emit(note, "LoanCancelled")
        .withArgs(1n);

      const loan = await note.getLoan(1n);
      expect(loan.status).to.equal(Status.Cancelled);
      expect(loan.closedAt).to.be.greaterThan(0n);
    });

    it("rejects an empty disbursement reference", async function () {
      const { note, core } = await networkHelpers.loadFixture(mintedFixture);

      await expect(note.connect(core).markFunded(1n, ethers.ZeroHash))
        .to.be.revertedWithCustomError(note, "EmptyReference");
    });

    it("forbids closing before funding", async function () {
      const { note, core } = await networkHelpers.loadFixture(mintedFixture);

      await expect(note.connect(core).closeLoan(1n, CloseReason.Repaid))
        .to.be.revertedWithCustomError(note, "InvalidTransition")
        .withArgs(1n, Status.Approved, Status.Closed);
    });

    it("forbids funding twice and cancelling after funding", async function () {
      const { note, core } = await networkHelpers.loadFixture(fundedFixture);

      await expect(note.connect(core).markFunded(1n, disbursementRef))
        .to.be.revertedWithCustomError(note, "InvalidTransition")
        .withArgs(1n, Status.Funded, Status.Funded);

      await expect(note.connect(core).cancelLoan(1n))
        .to.be.revertedWithCustomError(note, "InvalidTransition")
        .withArgs(1n, Status.Funded, Status.Cancelled);
    });

    it("treats Closed as final", async function () {
      const { note, core } = await networkHelpers.loadFixture(fundedFixture);
      await note.connect(core).closeLoan(1n, CloseReason.Repaid);

      await expect(note.connect(core).markFunded(1n, disbursementRef))
        .to.be.revertedWithCustomError(note, "InvalidTransition")
        .withArgs(1n, Status.Closed, Status.Funded);
      await expect(note.connect(core).closeLoan(1n, CloseReason.Repaid))
        .to.be.revertedWithCustomError(note, "InvalidTransition")
        .withArgs(1n, Status.Closed, Status.Closed);
    });

    it("treats Cancelled as final", async function () {
      const { note, core } = await networkHelpers.loadFixture(mintedFixture);
      await note.connect(core).cancelLoan(1n);

      await expect(note.connect(core).markFunded(1n, disbursementRef))
        .to.be.revertedWithCustomError(note, "InvalidTransition")
        .withArgs(1n, Status.Cancelled, Status.Funded);
      await expect(note.connect(core).cancelLoan(1n))
        .to.be.revertedWithCustomError(note, "InvalidTransition")
        .withArgs(1n, Status.Cancelled, Status.Cancelled);
    });

    it("reverts for a loan that does not exist", async function () {
      const { note, core } = await networkHelpers.loadFixture(deployFixture);

      await expect(note.connect(core).markFunded(99n, disbursementRef))
        .to.be.revertedWithCustomError(note, "ERC721NonexistentToken")
        .withArgs(99n);
      await expect(note.getLoan(99n))
        .to.be.revertedWithCustomError(note, "ERC721NonexistentToken")
        .withArgs(99n);
    });

    it("only the operator can change status", async function () {
      const { note, stranger } = await networkHelpers.loadFixture(mintedFixture);

      await expect(note.connect(stranger).markFunded(1n, disbursementRef))
        .to.be.revertedWithCustomError(note, "AccessControlUnauthorizedAccount");
      await expect(note.connect(stranger).cancelLoan(1n))
        .to.be.revertedWithCustomError(note, "AccessControlUnauthorizedAccount");
    });
  });

  describe("ownership", function () {
    it("the bank can transfer the note; status stays with the operator", async function () {
      const { note, core, bank, stranger } = await networkHelpers.loadFixture(mintedFixture);

      await note.connect(bank).transferFrom(bank.address, stranger.address, 1n);
      expect(await note.ownerOf(1n)).to.equal(stranger.address);

      // the new holder cannot change the loan; AL-Core still can
      await expect(note.connect(stranger).markFunded(1n, disbursementRef))
        .to.be.revertedWithCustomError(note, "AccessControlUnauthorizedAccount");
      await note.connect(core).markFunded(1n, disbursementRef);
      expect((await note.getLoan(1n)).status).to.equal(Status.Funded);
    });
  });
});
