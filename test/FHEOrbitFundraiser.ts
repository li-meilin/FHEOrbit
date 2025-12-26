import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { FHEOrbitFundraiser, FHEOrbitFundraiser__factory } from "../types";

type Signers = {
  deployer: HardhatEthersSigner;
  alice: HardhatEthersSigner;
};

async function deployFixture() {
  const factory = (await ethers.getContractFactory("FHEOrbitFundraiser")) as FHEOrbitFundraiser__factory;
  const fundraiser = (await factory.deploy()) as FHEOrbitFundraiser;
  const fundraiserAddress = await fundraiser.getAddress();
  return { fundraiser, fundraiserAddress };
}

describe("FHEOrbitFundraiser", function () {
  let signers: Signers;
  let fundraiser: FHEOrbitFundraiser;
  let fundraiserAddress: string;

  before(async function () {
    const ethSigners = await ethers.getSigners();
    signers = { deployer: ethSigners[0], alice: ethSigners[1] };
  });

  beforeEach(async function () {
    if (!fhevm.isMock) {
      console.warn(`This hardhat test suite cannot run on Sepolia Testnet`);
      this.skip();
    }
    ({ fundraiser, fundraiserAddress } = await deployFixture());
  });

  it("creates a campaign and accepts encrypted contributions", async function () {
    const endTime = (await time.latest()) + 3600;
    const targetWei = ethers.parseEther("3");

    const txCreate = await fundraiser.connect(signers.deployer).createCampaign("Demo", targetWei, BigInt(endTime));
    await txCreate.wait();

    const campaignId = 0n;
    const amountWei = ethers.parseEther("1");
    const encryptedInput = await fhevm
      .createEncryptedInput(fundraiserAddress, signers.alice.address)
      .add128(amountWei)
      .encrypt();

    const txContribute = await fundraiser
      .connect(signers.alice)
      .contribute(campaignId, encryptedInput.handles[0], encryptedInput.inputProof, { value: amountWei });
    await txContribute.wait();

    const [creator, name, target, end, ended, raisedWei, balanceWei] = await fundraiser.getCampaign(campaignId);
    expect(creator).to.eq(signers.deployer.address);
    expect(name).to.eq("Demo");
    expect(target).to.eq(targetWei);
    expect(end).to.eq(BigInt(endTime));
    expect(ended).to.eq(false);
    expect(raisedWei).to.eq(amountWei);
    expect(balanceWei).to.eq(amountWei);

    const encryptedContribution = await fundraiser.getEncryptedContributionWei(campaignId, signers.alice.address);
    const encryptedPoints = await fundraiser.getEncryptedPoints(campaignId, signers.alice.address);
    const encryptedTotal = await fundraiser.getEncryptedTotalRaisedWei(campaignId);

    const clearContribution = await fhevm.userDecryptEuint(
      FhevmType.euint128,
      encryptedContribution,
      fundraiserAddress,
      signers.alice,
    );
    const clearPoints = await fhevm.userDecryptEuint(
      FhevmType.euint128,
      encryptedPoints,
      fundraiserAddress,
      signers.alice,
    );
    const clearTotal = await fhevm.userDecryptEuint(
      FhevmType.euint128,
      encryptedTotal,
      fundraiserAddress,
      signers.deployer,
    );

    expect(clearContribution).to.eq(amountWei);
    expect(clearPoints).to.eq(1000n);
    expect(clearTotal).to.eq(amountWei);
  });

  it("prevents contributions after campaign is ended and allows withdrawal", async function () {
    const endTime = (await time.latest()) + 3600;
    const txCreate = await fundraiser
      .connect(signers.deployer)
      .createCampaign("Demo", ethers.parseEther("1"), BigInt(endTime));
    await txCreate.wait();

    const campaignId = 0n;
    const amountWei = ethers.parseEther("1");
    const encryptedInput = await fhevm
      .createEncryptedInput(fundraiserAddress, signers.alice.address)
      .add128(amountWei)
      .encrypt();

    const txContribute = await fundraiser
      .connect(signers.alice)
      .contribute(campaignId, encryptedInput.handles[0], encryptedInput.inputProof, { value: amountWei });
    await txContribute.wait();

    const contractBalanceBefore = await ethers.provider.getBalance(fundraiserAddress);
    expect(contractBalanceBefore).to.eq(amountWei);

    const txEnd = await fundraiser.connect(signers.deployer).endCampaign(campaignId);
    await txEnd.wait();

    await expect(
      fundraiser
        .connect(signers.alice)
        .contribute(campaignId, encryptedInput.handles[0], encryptedInput.inputProof, { value: amountWei }),
    ).to.be.revertedWithCustomError(fundraiser, "CampaignNotActive");

    const txWithdraw = await fundraiser.connect(signers.deployer).withdraw(campaignId);
    await txWithdraw.wait();

    const contractBalanceAfter = await ethers.provider.getBalance(fundraiserAddress);
    expect(contractBalanceAfter).to.eq(0n);

    const [, , , , ended, , balanceWei] = await fundraiser.getCampaign(campaignId);
    expect(ended).to.eq(true);
    expect(balanceWei).to.eq(0n);
  });
});
