import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Contract, ethers } from 'ethers';
import { useEthersSigner } from '../hooks/useEthersSigner';
import { useZamaInstance } from '../hooks/useZamaInstance';
import { CONTRACT_ABI, CONTRACT_ADDRESS, ZERO_HASH } from '../config/contracts';
import { publicClient } from '../lib/viemClient';

export function MyCampaignStats({ campaignId, userAddress }: { campaignId: bigint; userAddress: string }) {
  const queryClient = useQueryClient();
  const signerPromise = useEthersSigner();
  const { instance, isLoading: zamaLoading, error: zamaError } = useZamaInstance();

  const [decryptStatus, setDecryptStatus] = useState<string>('');
  const [actionStatus, setActionStatus] = useState<string>('');
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [isActing, setIsActing] = useState(false);

  const [decrypted, setDecrypted] = useState<{
    contributionWei: bigint;
    points: bigint;
    totalRaisedWei?: bigint;
  } | null>(null);

  const { data: campaign, isLoading: campaignLoading } = useQuery({
    queryKey: ['campaign', CONTRACT_ADDRESS, campaignId.toString()],
    queryFn: async () => {
      const [creator, name, targetWei, endTime, ended, raisedWei, balanceWei] = (await publicClient.readContract({
        address: CONTRACT_ADDRESS as `0x${string}`,
        abi: CONTRACT_ABI,
        functionName: 'getCampaign',
        args: [campaignId],
      })) as readonly [string, string, bigint, bigint, boolean, bigint, bigint];
      return { creator, name, targetWei, endTime, ended, raisedWei, balanceWei };
    },
  });

  const isCreator = useMemo(() => {
    if (!campaign) return false;
    return campaign.creator.toLowerCase() === userAddress.toLowerCase();
  }, [campaign, userAddress]);

  const { data: handles } = useQuery({
    queryKey: ['handles', CONTRACT_ADDRESS, campaignId.toString(), userAddress],
    queryFn: async () => {
      const [contribution, points, totalRaised] = await Promise.all([
        publicClient.readContract({
          address: CONTRACT_ADDRESS as `0x${string}`,
          abi: CONTRACT_ABI,
          functionName: 'getEncryptedContributionWei',
          args: [campaignId, userAddress as `0x${string}`],
        }) as Promise<string>,
        publicClient.readContract({
          address: CONTRACT_ADDRESS as `0x${string}`,
          abi: CONTRACT_ABI,
          functionName: 'getEncryptedPoints',
          args: [campaignId, userAddress as `0x${string}`],
        }) as Promise<string>,
        publicClient.readContract({
          address: CONTRACT_ADDRESS as `0x${string}`,
          abi: CONTRACT_ABI,
          functionName: 'getEncryptedTotalRaisedWei',
          args: [campaignId],
        }) as Promise<string>,
      ]);
      return { contribution, points, totalRaised };
    },
  });

  const decrypt = async () => {
    setDecryptStatus('');
    setDecrypted(null);

    if (!instance) {
      setDecryptStatus(zamaLoading ? 'Initializing encryption service…' : zamaError || 'Encryption service is not available.');
      return;
    }
    if (!signerPromise) {
      setDecryptStatus('Signer is not available.');
      return;
    }
    if (!handles) {
      setDecryptStatus('Missing encrypted handles.');
      return;
    }

    const zeroContribution = handles.contribution === ZERO_HASH;
    const zeroPoints = handles.points === ZERO_HASH;
    const zeroTotal = handles.totalRaised === ZERO_HASH;

    const handleContractPairs: Array<{ handle: string; contractAddress: string }> = [];
    if (!zeroContribution) handleContractPairs.push({ handle: handles.contribution, contractAddress: CONTRACT_ADDRESS });
    if (!zeroPoints) handleContractPairs.push({ handle: handles.points, contractAddress: CONTRACT_ADDRESS });
    if (isCreator && !zeroTotal) handleContractPairs.push({ handle: handles.totalRaised, contractAddress: CONTRACT_ADDRESS });

    const startTimeStamp = Math.floor(Date.now() / 1000).toString();
    const durationDays = '10';
    const contractAddresses = [CONTRACT_ADDRESS];

    setIsDecrypting(true);
    try {
      if (handleContractPairs.length === 0) {
        setDecrypted({ contributionWei: 0n, points: 0n, totalRaisedWei: isCreator ? 0n : undefined });
        setDecryptStatus('No encrypted data yet.');
        return;
      }

      const keypair = instance.generateKeypair();
      const eip712 = instance.createEIP712(keypair.publicKey, contractAddresses, startTimeStamp, durationDays);

      const signer = await signerPromise;
      if (!signer) throw new Error('Signer is not available');

      const signature = await signer.signTypedData(
        eip712.domain,
        { UserDecryptRequestVerification: eip712.types.UserDecryptRequestVerification },
        eip712.message,
      );

      const result = await instance.userDecrypt(
        handleContractPairs,
        keypair.privateKey,
        keypair.publicKey,
        signature.replace('0x', ''),
        contractAddresses,
        userAddress,
        startTimeStamp,
        durationDays,
      );

      const contributionWei = zeroContribution ? 0n : BigInt(result[handles.contribution] ?? '0');
      const points = zeroPoints ? 0n : BigInt(result[handles.points] ?? '0');
      const totalRaisedWei = !isCreator || zeroTotal ? undefined : BigInt(result[handles.totalRaised] ?? '0');

      setDecrypted({ contributionWei, points, totalRaisedWei });
      setDecryptStatus('Decryption completed.');
    } catch (err) {
      console.error(err);
      setDecryptStatus(err instanceof Error ? err.message : 'Failed to decrypt');
    } finally {
      setIsDecrypting(false);
    }
  };

  const endCampaign = async () => {
    setActionStatus('');
    if (!isCreator) return;
    if (!signerPromise) {
      setActionStatus('Signer is not available.');
      return;
    }
    setIsActing(true);
    try {
      const signer = await signerPromise;
      if (!signer) throw new Error('Signer is not available');
      const contract = new Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signer);
      const tx = await contract.endCampaign(campaignId);
      setActionStatus(`Waiting for confirmation: ${tx.hash}`);
      await tx.wait();
      await queryClient.invalidateQueries({ queryKey: ['campaign', CONTRACT_ADDRESS, campaignId.toString()] });
      await queryClient.invalidateQueries({ queryKey: ['campaigns', CONTRACT_ADDRESS] });
      setActionStatus('Campaign ended.');
    } catch (err) {
      console.error(err);
      setActionStatus(err instanceof Error ? err.message : 'Failed to end campaign');
    } finally {
      setIsActing(false);
    }
  };

  const withdraw = async () => {
    setActionStatus('');
    if (!isCreator) return;
    if (!signerPromise) {
      setActionStatus('Signer is not available.');
      return;
    }
    setIsActing(true);
    try {
      const signer = await signerPromise;
      if (!signer) throw new Error('Signer is not available');
      const contract = new Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signer);
      const tx = await contract.withdraw(campaignId);
      setActionStatus(`Waiting for confirmation: ${tx.hash}`);
      await tx.wait();
      await queryClient.invalidateQueries({ queryKey: ['campaign', CONTRACT_ADDRESS, campaignId.toString()] });
      await queryClient.invalidateQueries({ queryKey: ['campaigns', CONTRACT_ADDRESS] });
      setActionStatus('Withdrawal completed.');
    } catch (err) {
      console.error(err);
      setActionStatus(err instanceof Error ? err.message : 'Failed to withdraw');
    } finally {
      setIsActing(false);
    }
  };

  const endDate = campaign ? new Date(Number(campaign.endTime) * 1000) : null;

  return (
    <div>
      <div style={{ marginBottom: '0.75rem' }}>
        <div className="muted">
          Campaign: <span className="mono">{campaignId.toString()}</span>
        </div>
        {campaignLoading ? (
          <div className="muted">Loading campaign info…</div>
        ) : campaign ? (
          <div className="muted">
            <div>
              {campaign.name || '(unnamed)'} • Raised {ethers.formatEther(campaign.raisedWei)} / {ethers.formatEther(campaign.targetWei)} ETH
            </div>
            <div>
              Ends: {endDate?.toLocaleString()} • Creator: <span className="mono">{campaign.creator}</span>
            </div>
            <div>
              Balance (withdrawable): {ethers.formatEther(campaign.balanceWei)} ETH •{' '}
              <span className={`pill ${campaign.ended ? 'warn' : 'good'}`}>{campaign.ended ? 'Ended' : 'Active'}</span>
            </div>
          </div>
        ) : null}
      </div>

      <div className="grid" style={{ marginBottom: '1rem' }}>
        <div className="col-12 row" style={{ justifyContent: 'space-between' }}>
          <button className="button secondary" onClick={decrypt} disabled={isDecrypting || zamaLoading}>
            {isDecrypting ? 'Decrypting…' : 'Decrypt My Encrypted Stats'}
          </button>
          {decryptStatus ? <span className="muted">{decryptStatus}</span> : null}
        </div>

        {decrypted ? (
          <div className="col-12">
            <table className="table">
              <thead>
                <tr>
                  <th>Metric</th>
                  <th>Value</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>My contribution (encrypted)</td>
                  <td>
                    <span className="mono">{decrypted.contributionWei.toString()}</span> wei (
                    {ethers.formatEther(decrypted.contributionWei)} ETH)
                  </td>
                </tr>
                <tr>
                  <td>My points (encrypted)</td>
                  <td>
                    <span className="mono">{decrypted.points.toString()}</span>
                  </td>
                </tr>
                {isCreator ? (
                  <tr>
                    <td>Total raised (encrypted)</td>
                    <td>
                      <span className="mono">{(decrypted.totalRaisedWei ?? 0n).toString()}</span> wei (
                      {ethers.formatEther(decrypted.totalRaisedWei ?? 0n)} ETH)
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
            {!isCreator ? (
              <p className="muted" style={{ marginTop: '0.5rem' }}>
                Only the campaign creator can decrypt the encrypted total. Your wallet can always decrypt your own contribution and points.
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      {isCreator ? (
        <div className="grid">
          <div className="col-12 row" style={{ justifyContent: 'space-between' }}>
            <div className="row">
              <button className="button secondary" onClick={endCampaign} disabled={isActing}>
                End Campaign
              </button>
              <button className="button" onClick={withdraw} disabled={isActing}>
                Withdraw ETH
              </button>
            </div>
            {actionStatus ? <span className="muted">{actionStatus}</span> : null}
          </div>
        </div>
      ) : (
        <p className="muted">Creator actions (end/withdraw) are only available to the campaign creator.</p>
      )}
    </div>
  );
}

