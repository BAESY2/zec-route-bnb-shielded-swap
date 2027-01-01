// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {ShieldedSwapVault} from "../src/ShieldedSwapVault.sol";

/// forge script script/Deploy.s.sol --rpc-url $BSC_TESTNET_RPC_URL --private-key $DEPLOYER_KEY --broadcast
contract Deploy is Script {
    function run() external returns (ShieldedSwapVault vault) {
        require(block.chainid == 97 || block.chainid == 5611 || block.chainid == 31337, "testnets only");
        vm.startBroadcast();
        vault = new ShieldedSwapVault();
        vm.stopBroadcast();
        console.log("ShieldedSwapVault", address(vault));
    }
}
