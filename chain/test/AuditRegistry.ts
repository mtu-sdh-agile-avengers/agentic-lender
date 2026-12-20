import { expect } from "chai";
import { network } from "hardhat";

// Connects to an in-process simulated chain (a fresh one for every test run).
// In early Hardhat 3 releases this function was called network.connect().
const { ethers, networkHelpers } = await network.create();

// Must mirror AuditRegistry.EventType (enum values are their index).
const EventType = {
  Approved: 0n,
  ConditionallyApproved: 1n,
  Declined: 2n,
  Funded: 3n,
  Cancelled: 4n,
  Closed: 5n,
};

const appRef = ethers.id("loan-application-123"); // keccak256, same as Web3.keccak(text=...)
const actorRef = ethers.id("salt:officer-uid");
const docHash = ethers.sha256(ethers.toUtf8Bytes('{"decision":"Approved"}'));
const tampered = ethers.sha256(ethers.toUtf8Bytes('{"decision":"Declined"}'));

describe("AuditRegistry", function () {
  // loadFixture deploys once, snapshots the chain, and reverts to the snapshot before
  // every test that uses it: tests stay independent and fast.
  async function deployFixture() {
    const [admin, core, stranger] = await ethers.getSigners();
    const registry = await ethers.deployContract("AuditRegistry", [admin.address, core.address]);
    return { registry, admin, core, stranger };
  }

  describe("deployment", function () {
    it("grants the roles passed to the constructor", async function () {
      const { registry, admin, core } = await networkHelpers.loadFixture(deployFixture);

      expect(await registry.hasRole(await registry.DEFAULT_ADMIN_ROLE(), admin.address)).to.equal(true);
      expect(await registry.hasRole(await registry.RECORDER_ROLE(), core.address)).to.equal(true);
      // roles are independent: admin manages roles but cannot record
      expect(await registry.hasRole(await registry.RECORDER_ROLE(), admin.address)).to.equal(false);
    });

    it("rejects a zero admin or recorder", async function () {
      const [admin] = await ethers.getSigners();
      const factory = await ethers.getContractFactory("AuditRegistry");

      await expect(factory.deploy(ethers.ZeroAddress, admin.address))
        .to.be.revertedWithCustomError(factory, "ZeroAddress");
      await expect(factory.deploy(admin.address, ethers.ZeroAddress))
        .to.be.revertedWithCustomError(factory, "ZeroAddress");
    });
  });

  describe("record", function () {
    it("appends a record and emits Recorded", async function () {
      const { registry, core } = await networkHelpers.loadFixture(deployFixture);

      await expect(registry.connect(core).record(appRef, EventType.Approved, docHash, actorRef))
        .to.emit(registry, "Recorded")
        .withArgs(appRef, 0n, EventType.Approved, docHash, actorRef);

      expect(await registry.recordCount(appRef)).to.equal(1n);

      const rec = await registry.getRecord(appRef, 0n);
      expect(rec.docHash).to.equal(docHash);
      expect(rec.actorRef).to.equal(actorRef);
      expect(rec.eventType).to.equal(EventType.Approved);
      expect(rec.timestamp).to.be.greaterThan(0n);
    });

    it("keeps the full history in order", async function () {
      const { registry, core } = await networkHelpers.loadFixture(deployFixture);

      await registry.connect(core).record(appRef, EventType.Approved, docHash, actorRef);
      await registry.connect(core).record(appRef, EventType.Funded, tampered, actorRef);

      expect(await registry.recordCount(appRef)).to.equal(2n);
      expect((await registry.getRecord(appRef, 0n)).eventType).to.equal(EventType.Approved);
      expect((await registry.getRecord(appRef, 1n)).eventType).to.equal(EventType.Funded);
    });

    it("keeps applications separate", async function () {
      const { registry, core } = await networkHelpers.loadFixture(deployFixture);
      const otherRef = ethers.id("loan-application-456");

      await registry.connect(core).record(appRef, EventType.Approved, docHash, actorRef);

      expect(await registry.recordCount(appRef)).to.equal(1n);
      expect(await registry.recordCount(otherRef)).to.equal(0n);
    });

    it("rejects empty references", async function () {
      const { registry, core } = await networkHelpers.loadFixture(deployFixture);
      const zero = ethers.ZeroHash;

      for (const args of [
        [zero, EventType.Approved, docHash, actorRef],
        [appRef, EventType.Approved, zero, actorRef],
        [appRef, EventType.Approved, docHash, zero],
      ] as const) {
        await expect(registry.connect(core).record(...args))
          .to.be.revertedWithCustomError(registry, "EmptyReference");
      }
    });

    it("only the recorder can write, even the admin cannot", async function () {
      const { registry, admin, stranger } = await networkHelpers.loadFixture(deployFixture);
      const role = await registry.RECORDER_ROLE();

      for (const signer of [stranger, admin]) {
        await expect(registry.connect(signer).record(appRef, EventType.Approved, docHash, actorRef))
          .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount")
          .withArgs(signer.address, role);
      }
    });

    it("a revoked recorder can no longer write", async function () {
      const { registry, admin, core } = await networkHelpers.loadFixture(deployFixture);
      const role = await registry.RECORDER_ROLE();

      await registry.connect(admin).revokeRole(role, core.address);

      await expect(registry.connect(core).record(appRef, EventType.Approved, docHash, actorRef))
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount");
    });
  });

  describe("verify", function () {
    it("returns true only for the original hash", async function () {
      const { registry, core } = await networkHelpers.loadFixture(deployFixture);
      await registry.connect(core).record(appRef, EventType.Approved, docHash, actorRef);

      expect(await registry.verify(appRef, 0n, docHash)).to.equal(true);
      expect(await registry.verify(appRef, 0n, tampered)).to.equal(false);
    });

    it("returns false for a missing record and getRecord reverts", async function () {
      const { registry } = await networkHelpers.loadFixture(deployFixture);

      expect(await registry.verify(appRef, 0n, docHash)).to.equal(false);
      await expect(registry.getRecord(appRef, 0n))
        .to.be.revertedWithCustomError(registry, "RecordNotFound")
        .withArgs(appRef, 0n);
    });
  });
});