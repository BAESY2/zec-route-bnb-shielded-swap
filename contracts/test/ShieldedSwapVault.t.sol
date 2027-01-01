// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test, Vm} from "forge-std/Test.sol";
import {ShieldedSwapVault as Vault} from "../src/ShieldedSwapVault.sol";

contract ShieldedSwapVaultTest is Test {
    Vault vault;
    address user = makeAddr("user");
    address payable maker = payable(makeAddr("maker"));
    address relayer = makeAddr("relayer");
    bytes32 constant SECRET = bytes32(uint256(0xC0FFEE));
    bytes32 constant SALT_C = keccak256("claim salt");
    bytes32 constant SALT_R = keccak256("refund salt");
    bytes32 constant SALT_Z = keccak256("zcash salt");
    string constant UA = "utest1examplereceiveraddress";

    function setUp() public {
        vm.warp(1_800_000_000);
        vault = new Vault();
        vm.deal(user, 100 ether);
    }

    function _terms(uint256 amount) internal view returns (Vault.Terms memory) {
        return Vault.Terms({
            amount: amount,
            hashlock: sha256(abi.encodePacked(SECRET)),
            claimCommit: vault.commitTo(maker, SALT_C),
            refundCommit: vault.commitTo(user, SALT_R),
            deliveryCommit: vault.commitToZcash(UA, SALT_Z),
            timelock: uint64(block.timestamp + 2 hours)
        });
    }

    function _lock(Vault.Terms memory t) internal returns (bytes32) {
        vm.prank(user);
        return vault.lock{value: t.amount}(t.hashlock, t.claimCommit, t.refundCommit, t.deliveryCommit, t.timelock);
    }

    function test_LockThenClaimPaysCommittedRecipient() public {
        Vault.Terms memory t = _terms(1 ether);
        bytes32 id = _lock(t);
        assertEq(id, vault.idOf(t));
        assertEq(uint8(vault.statusOf(id)), uint8(Vault.Status.Locked));

        vm.expectEmit(address(vault));
        emit Vault.Claimed(id, t.hashlock, SECRET);
        vm.prank(relayer);
        vault.claim(t, SECRET, maker, SALT_C);

        assertEq(maker.balance, 1 ether);
        assertEq(relayer.balance, 0);
        assertEq(address(vault).balance, 0);
        assertEq(uint8(vault.statusOf(id)), uint8(Vault.Status.Claimed));
    }

    function test_RefundOnlyAfterTimelock() public {
        Vault.Terms memory t = _terms(1 ether);
        _lock(t);
        vm.warp(t.timelock - 1);
        vm.expectRevert(Vault.TooEarly.selector);
        vault.refund(t, payable(user), SALT_R);

        vm.warp(t.timelock);
        vm.prank(relayer);
        vault.refund(t, payable(user), SALT_R);
        assertEq(user.balance, 100 ether);
    }

    function test_LateClaimStillWorksUntilRefunded() public {
        Vault.Terms memory t = _terms(1 ether);
        _lock(t);
        vm.warp(t.timelock + 1);
        vault.claim(t, SECRET, maker, SALT_C);
        assertEq(maker.balance, 1 ether);
        vm.expectRevert(Vault.NotLocked.selector);
        vault.refund(t, payable(user), SALT_R);
    }

    function test_NoSecondPayout() public {
        Vault.Terms memory t = _terms(1 ether);
        _lock(t);
        vault.claim(t, SECRET, maker, SALT_C);
        vm.expectRevert(Vault.NotLocked.selector);
        vault.claim(t, SECRET, maker, SALT_C);
        vm.expectRevert(Vault.AlreadyExists.selector);
        _lock(t);
    }

    function test_FrontRunnerCannotRedirect() public {
        Vault.Terms memory t = _terms(1 ether);
        _lock(t);
        vm.prank(relayer);
        vm.expectRevert(Vault.WrongOpening.selector);
        vault.claim(t, SECRET, payable(relayer), SALT_C);
        vm.warp(t.timelock);
        vm.expectRevert(Vault.WrongOpening.selector);
        vault.refund(t, payable(relayer), SALT_R);
    }

    function test_RejectsBadInputs() public {
        Vault.Terms memory t = _terms(1 ether);
        vm.startPrank(user);
        vm.expectRevert(Vault.ZeroAmount.selector);
        vault.lock(t.hashlock, t.claimCommit, t.refundCommit, t.deliveryCommit, t.timelock);
        vm.expectRevert(Vault.BadTimelock.selector);
        vault.lock{value: 1}(
            t.hashlock, t.claimCommit, t.refundCommit, t.deliveryCommit, uint64(block.timestamp + 9 minutes)
        );
        vm.expectRevert(Vault.BadTimelock.selector);
        vault.lock{value: 1}(
            t.hashlock, t.claimCommit, t.refundCommit, t.deliveryCommit, uint64(block.timestamp + 8 days)
        );
        vm.stopPrank();
    }

    function test_TamperedTermsAreUnknown() public {
        Vault.Terms memory t = _terms(1 ether);
        _lock(t);
        vm.deal(address(vault), 10 ether);
        t.amount = 10 ether;
        vm.expectRevert(Vault.NotLocked.selector);
        vault.claim(t, SECRET, maker, SALT_C);
    }

    function test_ReentrantRecipientGetsPaidOnce() public {
        Reenter bad = new Reenter(vault);
        Vault.Terms memory t = _terms(1 ether);
        t.claimCommit = vault.commitTo(address(bad), SALT_C);
        _lock(t);
        vm.deal(address(vault), 5 ether);
        bad.arm(t, SECRET, SALT_C);
        vault.claim(t, SECRET, payable(address(bad)), SALT_C);
        assertEq(address(bad).balance, 1 ether);
        assertTrue(bad.reentryFailed());
    }

    function test_RevertsWhenRecipientRejects() public {
        Vault.Terms memory t = _terms(1 ether);
        t.claimCommit = vault.commitTo(address(this), SALT_C);
        bytes32 id = _lock(t);
        vm.expectRevert(Vault.TransferFailed.selector);
        vault.claim(t, SECRET, payable(address(this)), SALT_C);
        assertEq(uint8(vault.statusOf(id)), uint8(Vault.Status.Locked));
    }

    function test_VerifyDelivery() public {
        Vault.Terms memory t = _terms(1 ether);
        _lock(t);
        assertFalse(vault.verifyDelivery(t, UA, SALT_Z), "not complete yet");
        vault.claim(t, SECRET, maker, SALT_C);
        assertTrue(vault.verifyDelivery(t, UA, SALT_Z));
        assertFalse(vault.verifyDelivery(t, "utest1someoneelse", SALT_Z));
        assertFalse(vault.verifyDelivery(t, UA, SALT_C));
    }

    /// The privacy claim, checked against what the EVM actually wrote.
    function test_LockWritesOneSlotAndLeaksNoAddress() public {
        Vault.Terms memory t = _terms(1 ether);
        vm.record();
        vm.recordLogs();
        bytes32 id = _lock(t);
        (, bytes32[] memory writes) = vm.accesses(address(vault));
        assertEq(writes.length, 1);
        assertEq(writes[0], keccak256(abi.encode(id, uint256(0))));
        assertEq(vm.load(address(vault), writes[0]), bytes32(uint256(1)));

        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertEq(logs.length, 1);
        bytes memory blob = abi.encodePacked(logs[0].topics, logs[0].data);
        assertFalse(_contains(blob, abi.encodePacked(user)), "refund address leaked");
        assertFalse(_contains(blob, abi.encodePacked(maker)), "claim address leaked");
        assertFalse(_contains(blob, bytes(UA)), "zcash address leaked");
    }

    function testFuzz_WrongSecretNeverPays(bytes32 guess) public {
        vm.assume(guess != SECRET);
        Vault.Terms memory t = _terms(1 ether);
        _lock(t);
        vm.expectRevert(Vault.WrongSecret.selector);
        vault.claim(t, guess, maker, SALT_C);
    }

    function testFuzz_ExactAmount(uint96 amount, uint32 delay) public {
        amount = uint96(bound(amount, 1, 50 ether));
        Vault.Terms memory t = _terms(amount);
        t.timelock = uint64(block.timestamp + bound(delay, 10 minutes, 7 days));
        _lock(t);
        vault.claim(t, SECRET, maker, SALT_C);
        assertEq(maker.balance, amount);
        assertEq(address(vault).balance, 0);
    }

    function _contains(bytes memory hay, bytes memory needle) private pure returns (bool) {
        for (uint256 i; i + needle.length <= hay.length; ++i) {
            uint256 j;
            while (j < needle.length && hay[i + j] == needle[j]) ++j;
            if (j == needle.length) return true;
        }
        return false;
    }
}

contract Reenter {
    Vault vault;
    Vault.Terms t;
    bytes32 secret;
    bytes32 salt;
    bool public reentryFailed;

    constructor(Vault v) {
        vault = v;
    }

    function arm(Vault.Terms memory t_, bytes32 secret_, bytes32 salt_) external {
        (t, secret, salt) = (t_, secret_, salt_);
    }

    receive() external payable {
        try vault.claim(t, secret, payable(address(this)), salt) {}
        catch {
            reentryFailed = true;
        }
    }
}

/// Drives random lock/claim/refund sequences and checks the vault always holds exactly what is owed.
contract Handler is Test {
    Vault public vault;
    uint256 public owed;
    Vault.Terms[] internal open;
    bytes32[] internal secrets;
    uint256 internal n;

    constructor(Vault v) {
        vault = v;
    }

    function lock(uint96 amount, uint32 delay) external {
        amount = uint96(bound(amount, 1, 10 ether));
        bytes32 s = keccak256(abi.encode(++n));
        Vault.Terms memory t = Vault.Terms(
            amount,
            sha256(abi.encodePacked(s)),
            vault.commitTo(address(0xA11CE), s),
            vault.commitTo(address(0xB0B), s),
            bytes32(0),
            uint64(block.timestamp + bound(delay, 10 minutes, 7 days))
        );
        vm.deal(address(this), amount);
        vault.lock{value: amount}(t.hashlock, t.claimCommit, t.refundCommit, t.deliveryCommit, t.timelock);
        open.push(t);
        secrets.push(s);
        owed += amount;
    }

    function claim(uint256 i) external {
        if (open.length == 0) return;
        i = i % open.length;
        vault.claim(open[i], secrets[i], payable(address(0xA11CE)), secrets[i]);
        _drop(i);
    }

    function refund(uint256 i) external {
        if (open.length == 0) return;
        i = i % open.length;
        if (block.timestamp < open[i].timelock) vm.warp(open[i].timelock);
        vault.refund(open[i], payable(address(0xB0B)), secrets[i]);
        _drop(i);
    }

    function _drop(uint256 i) private {
        owed -= open[i].amount;
        open[i] = open[open.length - 1];
        open.pop();
        secrets[i] = secrets[secrets.length - 1];
        secrets.pop();
    }
}

contract ShieldedSwapVaultInvariant is Test {
    Vault vault;
    Handler handler;

    function setUp() public {
        vm.warp(1_800_000_000);
        vault = new Vault();
        handler = new Handler(vault);
        targetContract(address(handler));
    }

    function invariant_VaultIsAlwaysSolvent() public view {
        assertEq(address(vault).balance, handler.owed());
    }
}
