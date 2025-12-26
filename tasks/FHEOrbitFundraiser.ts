import { FhevmType } from "@fhevm/hardhat-plugin";
import { task } from "hardhat/config";
import type { TaskArguments } from "hardhat/types";

function parseCampaignId(value: string): bigint {
  const asNumber = Number(value);
  if (!Number.isInteger(asNumber) || asNumber < 0) {
    throw new Error(`Invalid --campaignId (expected a non-negative integer)`);
  }
  return BigInt(asNumber);
}

/**
 * Example:
 *   - npx hardhat --network localhost task:fundraiser:address
 *   - npx hardhat --network sepolia task:fundraiser:address
 */
task("task:fundraiser:address", "Prints the deployed FHEOrbitFundraiser address").setAction(async function (
  _taskArguments: TaskArguments,
  hre,
) {
  const { deployments } = hre;
  const fundraiser = await deployments.get("FHEOrbitFundraiser");
  console.log("FHEOrbitFundraiser address is " + fundraiser.address);
});

/**
 * Example:
 *   - npx hardhat --network localhost task:fundraiser:create --name "My Campaign" --targetWei 1000000000000000000 --endTime 1735689600
 */
task("task:fundraiser:create", "Creates a new campaign")
  .addOptionalParam("address", "Optionally specify the fundraiser contract address")
  .addParam("name", "Campaign name")
  .addParam("targetWei", "Target amount in wei (uint256)")
  .addParam("endTime", "End time (unix timestamp, seconds)")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const { ethers, deployments } = hre;

    const deployment = taskArguments.address
      ? { address: taskArguments.address }
      : await deployments.get("FHEOrbitFundraiser");
    const [signer] = await ethers.getSigners();
    const contract = await ethers.getContractAt("FHEOrbitFundraiser", deployment.address, signer);

    const targetWei = BigInt(taskArguments.targetWei);
    const endTime = BigInt(taskArguments.endTime);

    const tx = await contract.createCampaign(taskArguments.name, targetWei, endTime);
    console.log(`Wait for tx:${tx.hash}...`);
    const receipt = await tx.wait();
    console.log(`tx:${tx.hash} status=${receipt?.status}`);
  });

/**
 * Example:
 *   - npx hardhat --network localhost task:fundraiser:contribute --campaignId 0 --amountWei 1000000000000000000
 */
task("task:fundraiser:contribute", "Contribute ETH and encrypted amount to a campaign")
  .addOptionalParam("address", "Optionally specify the fundraiser contract address")
  .addParam("campaignId", "Campaign id")
  .addParam("amountWei", "Contribution amount in wei (must match the ETH value you send)")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const { ethers, deployments, fhevm } = hre;

    await fhevm.initializeCLIApi();

    const deployment = taskArguments.address
      ? { address: taskArguments.address }
      : await deployments.get("FHEOrbitFundraiser");
    const [signer] = await ethers.getSigners();
    const contract = await ethers.getContractAt("FHEOrbitFundraiser", deployment.address, signer);

    const campaignId = parseCampaignId(taskArguments.campaignId);
    const amountWei = BigInt(taskArguments.amountWei);

    const encrypted = await fhevm.createEncryptedInput(deployment.address, signer.address).add128(amountWei).encrypt();
    const tx = await contract.contribute(campaignId, encrypted.handles[0], encrypted.inputProof, { value: amountWei });
    console.log(`Wait for tx:${tx.hash}...`);
    const receipt = await tx.wait();
    console.log(`tx:${tx.hash} status=${receipt?.status}`);
  });

/**
 * Example:
 *   - npx hardhat --network localhost task:fundraiser:decrypt --campaignId 0 --user 0x...
 */
task("task:fundraiser:decrypt", "Decrypts a user's encrypted contribution and points (requires ACL permission)")
  .addOptionalParam("address", "Optionally specify the fundraiser contract address")
  .addParam("campaignId", "Campaign id")
  .addParam("user", "User address to decrypt for")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const { ethers, deployments, fhevm } = hre;

    await fhevm.initializeCLIApi();

    const deployment = taskArguments.address
      ? { address: taskArguments.address }
      : await deployments.get("FHEOrbitFundraiser");
    const contract = await ethers.getContractAt("FHEOrbitFundraiser", deployment.address);
    const signers = await ethers.getSigners();

    const campaignId = parseCampaignId(taskArguments.campaignId);
    const user = taskArguments.user as string;

    const encryptedContribution = await contract.getEncryptedContributionWei(campaignId, user);
    const encryptedPoints = await contract.getEncryptedPoints(campaignId, user);
    const encryptedTotal = await contract.getEncryptedTotalRaisedWei(campaignId);

    const clearContribution = await fhevm.userDecryptEuint(
      FhevmType.euint128,
      encryptedContribution,
      deployment.address,
      signers[0],
    );
    const clearPoints = await fhevm.userDecryptEuint(
      FhevmType.euint128,
      encryptedPoints,
      deployment.address,
      signers[0],
    );
    const clearTotal = await fhevm.userDecryptEuint(FhevmType.euint128, encryptedTotal, deployment.address, signers[0]);

    console.log(`clearContributionWei: ${clearContribution}`);
    console.log(`clearPoints         : ${clearPoints}`);
    console.log(`clearTotalRaisedWei : ${clearTotal}`);
  });
