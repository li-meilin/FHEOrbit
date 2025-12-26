import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAccount } from 'wagmi';
import { Contract, ethers } from 'ethers';
import { useEthersSigner } from '../hooks/useEthersSigner';
import { CONTRACT_ABI, CONTRACT_ADDRESS } from '../config/contracts';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

export function CreateCampaign({ onCreated }: { onCreated: (campaignId: bigint) => void }) {
  const queryClient = useQueryClient();
  const { address } = useAccount();
  const signerPromise = useEthersSigner();

  const [name, setName] = useState('');
  const [targetEth, setTargetEth] = useState('1');
  const [endLocal, setEndLocal] = useState('');
  const [status, setStatus] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const configured = CONTRACT_ADDRESS.toLowerCase() !== ZERO_ADDRESS;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus('');

    if (!configured) {
      setStatus('Contract address is not set.');
      return;
    }
    if (!address || !signerPromise) {
      setStatus('Connect a wallet first.');
      return;
    }

    const endTimeMs = Date.parse(endLocal);
    if (!Number.isFinite(endTimeMs)) {
      setStatus('Please select an end time.');
      return;
    }

    const endTimeSec = BigInt(Math.floor(endTimeMs / 1000));
    const nowSec = BigInt(Math.floor(Date.now() / 1000));
    if (endTimeSec <= nowSec) {
      setStatus('End time must be in the future.');
      return;
    }

    let targetWei: bigint;
    try {
      targetWei = ethers.parseEther(targetEth);
    } catch {
      setStatus('Invalid target ETH amount.');
      return;
    }

    setIsSubmitting(true);
    try {
      const signer = await signerPromise;
      if (!signer) throw new Error('Signer is not available');

      const contract = new Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signer);
      const tx = await contract.createCampaign(name, targetWei, endTimeSec);
      setStatus(`Waiting for confirmation: ${tx.hash}`);
      const receipt = await tx.wait();

      let createdId: bigint | null = null;
      for (const log of receipt.logs) {
        try {
          const parsed = contract.interface.parseLog(log);
          if (parsed?.name === 'CampaignCreated') {
            createdId = parsed.args.campaignId as bigint;
            break;
          }
        } catch {
          // ignore non-matching logs
        }
      }

      await queryClient.invalidateQueries({ queryKey: ['campaigns', CONTRACT_ADDRESS] });
      setStatus('Campaign created successfully.');

      if (createdId !== null) onCreated(createdId);
    } catch (err) {
      console.error(err);
      setStatus(err instanceof Error ? err.message : 'Failed to create campaign');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <div className="grid">
        <div className="col-12">
          <label className="label">Name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Open Source Grants" />
        </div>

        <div className="col-6">
          <label className="label">Target (ETH)</label>
          <input className="input" value={targetEth} onChange={(e) => setTargetEth(e.target.value)} inputMode="decimal" />
        </div>

        <div className="col-6">
          <label className="label">End time</label>
          <input className="input" type="datetime-local" value={endLocal} onChange={(e) => setEndLocal(e.target.value)} />
        </div>

        <div className="col-12 row" style={{ justifyContent: 'space-between' }}>
          <button className="button" type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Creating…' : 'Create Campaign'}
          </button>
          {status ? <span className="muted">{status}</span> : null}
        </div>
      </div>
    </form>
  );
}

