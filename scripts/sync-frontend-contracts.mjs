import fs from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();
const deploymentPath = path.join(repoRoot, "deployments", "sepolia", "FHEOrbitFundraiser.json");
const frontendOutPath = path.join(repoRoot, "frontend", "src", "config", "contracts.ts");

if (!fs.existsSync(deploymentPath)) {
  console.error(`Missing deployment file: ${deploymentPath}`);
  console.error(`Deploy first: npm run deploy:sepolia`);
  process.exit(1);
}

const deployment = JSON.parse(fs.readFileSync(deploymentPath, "utf8"));
const address = deployment?.address;
const abi = deployment?.abi;

if (typeof address !== "string" || !address.startsWith("0x") || address.length !== 42) {
  console.error(`Invalid deployment address in ${deploymentPath}`);
  process.exit(1);
}
if (!Array.isArray(abi)) {
  console.error(`Invalid deployment abi in ${deploymentPath}`);
  process.exit(1);
}

const out = `// Auto-generated contract config (address + ABI).
// Source: deployments/sepolia/FHEOrbitFundraiser.json
// Do not edit manually.

export const CONTRACT_ADDRESS = '${address}';

export const CONTRACT_ABI = ${JSON.stringify(abi, null, 2)} as const;

export const ZERO_HASH = '0x0000000000000000000000000000000000000000000000000000000000000000';
`;

fs.writeFileSync(frontendOutPath, out, "utf8");
console.log(`Updated ${path.relative(repoRoot, frontendOutPath)} from ${path.relative(repoRoot, deploymentPath)}`);
