// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title ShieldedSwapVault
/// @notice BNB Chain leg of an atomic swap against ZEC. Funds move only when the preimage of
/// `hashlock` is revealed, and that same preimage unlocks the ZEC locked under the same hash on
/// Zcash. Neither side, nor the operator of any website, can take both.
///
/// Privacy: a swap is one storage slot, keyed by a hash of its terms. Recipient, refund and Zcash
/// delivery addresses enter as salted commitments and are never written to storage or events. The
/// payout address becomes visible when the payout happens, because a transfer must name it; the
/// Zcash address never does.
///
/// There is no owner, no fee, no pause and no upgrade path.
contract ShieldedSwapVault {
    enum Status {
        None,
        Locked,
        Claimed,
        Refunded
    }

    /// @param amount         wei locked
    /// @param hashlock       sha256 of the 32-byte secret, shared with the Zcash script
    /// @param claimCommit    commitTo(address that receives the funds on claim, salt)
    /// @param refundCommit   commitTo(address that receives the funds on refund, salt)
    /// @param deliveryCommit commitToZcash(unified address, salt); zero when ZEC is the input
    /// @param timelock       unix time from which a refund is possible
    struct Terms {
        uint256 amount;
        bytes32 hashlock;
        bytes32 claimCommit;
        bytes32 refundCommit;
        bytes32 deliveryCommit;
        uint64 timelock;
    }

    uint256 public constant MIN_LOCK = 10 minutes;
    uint256 public constant MAX_LOCK = 7 days;

    bytes32 private constant ZCASH_DOMAIN = keccak256("ZecRoute.ZcashDelivery.v1");

    mapping(bytes32 swapId => Status) public statusOf;

    event Locked(
        bytes32 indexed swapId,
        bytes32 indexed hashlock,
        uint256 amount,
        bytes32 claimCommit,
        bytes32 refundCommit,
        bytes32 deliveryCommit,
        uint64 timelock
    );
    event Claimed(bytes32 indexed swapId, bytes32 indexed hashlock, bytes32 secret);
    event Refunded(bytes32 indexed swapId, bytes32 indexed hashlock);

    error ZeroAmount();
    error BadTimelock();
    error AlreadyExists();
    error NotLocked();
    error WrongSecret();
    error WrongOpening();
    error TooEarly();
    error TransferFailed();

    /// @notice Lock native BNB. The swap id also binds this chain and this contract.
    function lock(bytes32 hashlock, bytes32 claimCommit, bytes32 refundCommit, bytes32 deliveryCommit, uint64 timelock)
        external
        payable
        returns (bytes32 swapId)
    {
        if (msg.value == 0) revert ZeroAmount();
        if (timelock < block.timestamp + MIN_LOCK || timelock > block.timestamp + MAX_LOCK) revert BadTimelock();

        swapId = idOf(Terms(msg.value, hashlock, claimCommit, refundCommit, deliveryCommit, timelock));
        if (statusOf[swapId] != Status.None) revert AlreadyExists();
        statusOf[swapId] = Status.Locked;

        emit Locked(swapId, hashlock, msg.value, claimCommit, refundCommit, deliveryCommit, timelock);
    }

    /// @notice Pay the committed recipient. Anyone may submit this, so the recipient can be a brand
    /// new wallet with no gas; a front-runner can only complete the same payout.
    /// @dev Stays available after `timelock` until refunded: revealing the secret on time must not
    /// cost the recipient the payout because a transaction was mined late.
    function claim(Terms calldata terms, bytes32 secret, address payable to, bytes32 salt) external {
        if (sha256(abi.encodePacked(secret)) != terms.hashlock) revert WrongSecret();
        if (commitTo(to, salt) != terms.claimCommit) revert WrongOpening();
        bytes32 swapId = _close(terms, Status.Claimed);
        emit Claimed(swapId, terms.hashlock, secret);
        _pay(to, terms.amount);
    }

    /// @notice Return the funds to the committed refund address once `timelock` has passed.
    function refund(Terms calldata terms, address payable to, bytes32 salt) external {
        if (block.timestamp < terms.timelock) revert TooEarly();
        if (commitTo(to, salt) != terms.refundCommit) revert WrongOpening();
        bytes32 swapId = _close(terms, Status.Refunded);
        emit Refunded(swapId, terms.hashlock);
        _pay(to, terms.amount);
    }

    /// @notice Check a disclosed receipt: true only if this swap completed and was committed, before
    /// any funds moved, to delivering to exactly this Zcash address.
    function verifyDelivery(Terms calldata terms, string calldata zcashAddress, bytes32 salt)
        external
        view
        returns (bool)
    {
        return statusOf[idOf(terms)] == Status.Claimed && commitToZcash(zcashAddress, salt) == terms.deliveryCommit;
    }

    function idOf(Terms memory terms) public view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(this), terms));
    }

    function commitTo(address account, bytes32 salt) public pure returns (bytes32) {
        return keccak256(abi.encode(account, salt));
    }

    function commitToZcash(string memory zcashAddress, bytes32 salt) public pure returns (bytes32) {
        return keccak256(abi.encode(ZCASH_DOMAIN, zcashAddress, salt));
    }

    function _close(Terms calldata terms, Status to) private returns (bytes32 swapId) {
        swapId = idOf(terms);
        if (statusOf[swapId] != Status.Locked) revert NotLocked();
        statusOf[swapId] = to;
    }

    function _pay(address payable to, uint256 amount) private {
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
