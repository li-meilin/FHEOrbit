import { useQuery } from '@tanstack/react-query';
import { formatEther } from 'ethers';
import { CONTRACT_ABI, CONTRACT_ADDRESS } from '../config/contracts';
import { publicClient } from '../lib/viemClient';

type CampaignRow = {
  id: bigint;
  creator: string;
  name: string;
  targetWei: bigint;
  endTime: bigint;
  ended: boolean;
  raisedWei: bigint;
  balanceWei: bigint;
};

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

function isConfiguredAddress(address: string) {
  return address.toLowerCase() !== ZERO_ADDRESS;
}

export function CampaignList({
  selectedCampaignId,
  onSelectCampaignId,
}: {
  selectedCampaignId: bigint | null;
  onSelectCampaignId: (id: bigint) => void;
}) {
  const configured = isConfiguredAddress(CONTRACT_ADDRESS);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['campaigns', CONTRACT_ADDRESS],
    enabled: configured,
    queryFn: async (): Promise<CampaignRow[]> => {
      const count = (await publicClient.readContract({
        address: CONTRACT_ADDRESS as `0x${string}`,
        abi: CONTRACT_ABI,
        functionName: 'campaignCount',
      })) as bigint;

      const n = Number(count);
      if (!Number.isSafeInteger(n) || n < 0) {
        throw new Error('Unexpected campaignCount result');
      }

      if (n === 0) return [];

      const contracts = Array.from({ length: n }, (_, i) => ({
        address: CONTRACT_ADDRESS as `0x${string}`,
        abi: CONTRACT_ABI,
        functionName: 'getCampaign' as const,
        args: [BigInt(i)] as const,
      }));

      const results = await publicClient.multicall({ contracts, allowFailure: true });

      return results
        .map((r, index) => {
          if (r.status !== 'success') return null;
          const [creator, name, targetWei, endTime, ended, raisedWei, balanceWei] = r.result as readonly [
            string,
            string,
            bigint,
            bigint,
            boolean,
            bigint,
            bigint,
          ];
          return { id: BigInt(index), creator, name, targetWei, endTime, ended, raisedWei, balanceWei };
        })
        .filter((x): x is CampaignRow => x !== null);
    },
  });

  if (!configured) {
    return (
      <div>
        <p className="error">
          Contract address is not set. Deploy to Sepolia and run <span className="mono">node scripts/sync-frontend-contracts.mjs</span>.
        </p>
      </div>
    );
  }

  if (isLoading) return <p className="muted">Loading campaigns…</p>;
  if (error) return <p className="error">{(error as Error).message}</p>;

  const campaigns = data ?? [];

  return (
    <div>
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: '0.75rem' }}>
        <div className="muted">
          Selected: <span className="mono">{selectedCampaignId === null ? 'none' : selectedCampaignId.toString()}</span>
        </div>
        <button className="button secondary" onClick={() => refetch()}>
          Refresh
        </button>
      </div>

      {campaigns.length === 0 ? (
        <p className="muted">No campaigns yet. Create one in the Create tab.</p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Name</th>
              <th>Creator</th>
              <th>Progress</th>
              <th>Ends</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {campaigns.map((c) => {
              const endDate = new Date(Number(c.endTime) * 1000);
              const endedByTime = Date.now() >= endDate.getTime();
              const status = c.ended ? 'Ended' : endedByTime ? 'Ended (time)' : 'Active';
              const isSelected = selectedCampaignId === c.id;

              return (
                <tr key={c.id.toString()}>
                  <td className="mono">{c.id.toString()}</td>
                  <td>{c.name || <span className="muted">(unnamed)</span>}</td>
                  <td className="mono">{c.creator.slice(0, 6)}…{c.creator.slice(-4)}</td>
                  <td>
                    {formatEther(c.raisedWei)} / {formatEther(c.targetWei)} ETH
                  </td>
                  <td>{endDate.toLocaleString()}</td>
                  <td>
                    <span className={`pill ${status.startsWith('Active') ? 'good' : 'warn'}`}>{status}</span>
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <button
                      className={`button ${isSelected ? 'secondary' : ''}`}
                      onClick={() => onSelectCampaignId(c.id)}
                    >
                      {isSelected ? 'Selected' : 'Select'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

