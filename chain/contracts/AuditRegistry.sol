// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

contract AuditRegistry is AccessControl {
    // ---- roles
    bytes32 public constant RECORDER_ROLE = keccak256("RECORDER_ROLE");

    // ---- types
    enum EventType { Approved, ConditionallyApproved, Declined, Funded, Cancelled, Closed }

    struct Record {
        bytes32   docHash;    // SHA-256 of the canonical JSON snapshot
        bytes32   actorRef;   // keccak256(salt + officer uid)
        EventType eventType;
        uint64    timestamp;  // block time, unix seconds
    }

    // ---- storage
    mapping(bytes32 applicationRef => Record[]) private _records;

    // ---- events and errors
    event Recorded(
        bytes32 indexed applicationRef,
        uint256 indexed index,
        EventType eventType,
        bytes32 docHash,
        bytes32 actorRef
    );
    error ZeroAddress();
    error EmptyReference();
    error RecordNotFound(bytes32 applicationRef, uint256 index);

    // ---- setup
    constructor(address admin, address recorder) {
        if (admin == address(0) || recorder == address(0)) revert ZeroAddress();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(RECORDER_ROLE, recorder);
    }

    // ---- write
    function record(bytes32 applicationRef, EventType eventType, bytes32 docHash, bytes32 actorRef)
        external onlyRole(RECORDER_ROLE) returns (uint256 index)
    {
        if (applicationRef == bytes32(0) || docHash == bytes32(0) || actorRef == bytes32(0)) {
            revert EmptyReference();
        }
        index = _records[applicationRef].length;
        _records[applicationRef].push(Record(docHash, actorRef, eventType, uint64(block.timestamp)));
        emit Recorded(applicationRef, index, eventType, docHash, actorRef);
    }

    // ---- read
    function recordCount(bytes32 applicationRef) external view returns (uint256) {
        return _records[applicationRef].length;
    }

    function getRecord(bytes32 applicationRef, uint256 index) external view returns (Record memory) {
        if (index >= _records[applicationRef].length) revert RecordNotFound(applicationRef, index);
        return _records[applicationRef][index];
    }

    function verify(bytes32 applicationRef, uint256 index, bytes32 docHash) external view returns (bool) {
        Record[] storage recs = _records[applicationRef];
        return index < recs.length && recs[index].docHash == docHash;
    }
}