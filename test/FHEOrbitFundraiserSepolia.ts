import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import { deployments, ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { FHEOrbitFundraiser } from "../types";

type Signers = {
  alice: HardhatEthersSigner;
};

describe("FHEOrbitFundraiserSepolia", function () {
  let signers: Signers;
  let fundraiser: FHEOrbitFundraiser;
  let fundraiserAddress: string;

  before(async function () {
    if (fhevm.isMock) {
      console.warn(`This hardhat test suite can only run on Sepolia Testnet`);
      this.skip();
    }

    try {
      const deployment = await deployments.get("FHEOrbitFundraiser");
      fundraiserAddress = deployment.address;
      fundraiser = await ethers.getContractAt("FHEOrbitFundraiser", deployment.address);
    } catch (e) {
      (e as Error).message += ". Call 'npx hardhat deploy --network sepolia'";
      throw e;
    }

    const ethSigners = await ethers.getSigners();
    signers = { alice: ethSigners[0] };
  });

  it("decrypts encrypted totals (requires permissions)", async function () {
    this.timeout(4 * 40000);

    const count = await fundraiser.campaignCount();
    expect(count).to.be.gte(0n);

    if (count === 0n) {
      console.log("No campaigns found. Create one via task:fundraiser:create and contribute first.");
      return;
    }

    const campaignId = 0n;
    const encryptedTotal = await fundraiser.getEncryptedTotalRaisedWei(campaignId);

    if (encryptedTotal === ethers.ZeroHash) {
      console.log("Encrypted total is uninitialized.");
      return;
    }

    const clearTotal = await fhevm.userDecryptEuint(
      FhevmType.euint128,
      encryptedTotal,
      fundraiserAddress,
      signers.alice,
    );
    console.log(`clearTotalRaisedWei: ${clearTotal}`);
  });
});
