import { useMemo, useState } from "react";
import { Contract, ethers } from "ethers";
import { useAccount } from "wagmi";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEthersSigner } from "../hooks/useEthersSigner";
import { useZamaInstance } from "../hooks/useZamaInstance";
import { CONTRACT_ABI, CONTRACT_ADDRESS } from "../config/contracts";
import { publicClient } from "../lib/viemClient";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

export function ContributeCampaign({ campaignId }: { campaignId: bigint }) {
  const queryClient = useQueryClient();
  const { address } = useAccount();
  const signerPromise = useEthersSigner();
  const { instance, isLoading: zamaLoading, error: zamaError } = useZamaInstance();

  const [amountEth, setAmountEth] = useState("0.1");
  const [status, setStatus] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const configured = CONTRACT_ADDRESS.toLowerCase() !== ZERO_ADDRESS;

  const { data: campaign, isLoading: campaignLoading } = useQuery({
    queryKey: ["campaign", CONTRACT_ADDRESS, campaignId.toString()],
    enabled: configured,
    queryFn: async () => {
      const [creator, name, targetWei, endTime, ended, raisedWei] = (await publicClient.readContract({
        address: CONTRACT_ADDRESS as `0x${string}`,
        abi: CONTRACT_ABI,
        functionName: "getCampaign",
        args: [campaignId],
      })) as readonly [string, string, bigint, bigint, boolean, bigint, bigint];
      return { creator, name, targetWei, endTime, ended, raisedWei };
    },
  });

  const endDate = useMemo(() => (campaign ? new Date(Number(campaign.endTime) * 1000) : null), [campaign]);
  const isActive = campaign ? !campaign.ended && (endDate ? Date.now() < endDate.getTime() : true) : false;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus("");

    if (!configured) {
      setStatus("Contract address is not set.");
      return;
    }
    if (!address || !signerPromise) {
      setStatus("Connect a wallet first.");
      return;
    }
    if (!instance) {
      setStatus(zamaLoading ? "Initializing encryption service…" : zamaError || "Encryption service is not available.");
      return;
    }
    if (campaign && !isActive) {
      setStatus("This campaign is not active.");
      return;
    }

    let amountWei: bigint;
    try {
      amountWei = ethers.parseEther(amountEth);
    } catch {
      setStatus("Invalid ETH amount.");
      return;
    }
    if (amountWei <= 0n) {
      setStatus("Amount must be > 0.");
      return;
    }

    setIsSubmitting(true);
    try {
      const signer = await signerPromise;
      if (!signer) throw new Error("Signer is not available");

      const input = instance.createEncryptedInput(CONTRACT_ADDRESS, address);
      input.add128(amountWei);
      const encryptedInput = await input.encrypt();

      const contract = new Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signer);
      const tx = await contract.contribute(campaignId, encryptedInput.handles[0], encryptedInput.inputProof, {
        value: amountWei,
      });
      setStatus(`Waiting for confirmation: ${tx.hash}`);
      await tx.wait();

      await queryClient.invalidateQueries({ queryKey: ["campaigns", CONTRACT_ADDRESS] });
      await queryClient.invalidateQueries({ queryKey: ["campaign", CONTRACT_ADDRESS, campaignId.toString()] });
      setStatus("Contribution confirmed.");
    } catch (err) {
      console.error(err);
      setStatus(err instanceof Error ? err.message : "Failed to contribute");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div>
      <div style={{ marginBottom: "0.75rem" }}>
        <div className="muted">
          Campaign: <span className="mono">{campaignId.toString()}</span>
        </div>
        {campaignLoading ? (
          <div className="muted">Loading campaign info…</div>
        ) : campaign ? (
          <div className="muted">
            <div>
              {campaign.name || "(unnamed)"} • Raised {ethers.formatEther(campaign.raisedWei)} /{" "}
              {ethers.formatEther(campaign.targetWei)} ETH
            </div>
            <div>
              Ends: {endDate?.toLocaleString()} • Status:{" "}
              <span className={`pill ${isActive ? "good" : "warn"}`}>{isActive ? "Active" : "Ended"}</span>
            </div>
          </div>
        ) : null}
      </div>

      <form onSubmit={submit}>
        <div className="grid">
          <div className="col-6">
            <label className="label">Amount (ETH)</label>
            <input
              className="input"
              value={amountEth}
              onChange={(e) => setAmountEth(e.target.value)}
              inputMode="decimal"
            />
          </div>
          <div className="col-6">
            <label className="label">Encrypted accounting</label>
            <input className="input" value="euint128 (Zama FHE)" readOnly />
          </div>
          <div className="col-12 row" style={{ justifyContent: "space-between" }}>
            <button className="button" type="submit" disabled={isSubmitting || zamaLoading || !isActive}>
              {isSubmitting ? "Submitting…" : "Contribute"}
            </button>
            {status ? <span className="muted">{status}</span> : null}
          </div>
        </div>
      </form>
    </div>
  );
}
