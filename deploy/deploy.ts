import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { deployer } = await hre.getNamedAccounts();
  const { deploy } = hre.deployments;

  const deployedFundraiser = await deploy("FHEOrbitFundraiser", {
    from: deployer,
    log: true,
  });

  console.log(`FHEOrbitFundraiser contract: `, deployedFundraiser.address);
};
export default func;
func.id = "deploy_fheOrbitFundraiser"; // id required to prevent reexecution
func.tags = ["FHEOrbitFundraiser"];
