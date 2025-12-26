import { useState } from 'react';
import { useAccount } from 'wagmi';
import { Header } from './Header';
import { CampaignList } from './CampaignList';
import { CreateCampaign } from './CreateCampaign';
import { ContributeCampaign } from './ContributeCampaign';
import { MyCampaignStats } from './MyCampaignStats';
import '../styles/FundraiserApp.css';

type Tab = 'campaigns' | 'create' | 'contribute' | 'me';

export function FundraiserApp() {
  const { address } = useAccount();
  const [activeTab, setActiveTab] = useState<Tab>('campaigns');
  const [selectedCampaignId, setSelectedCampaignId] = useState<bigint | null>(null);

  return (
    <div className="app-shell">
      <Header />

      <main className="app-main">
        <section className="app-card">
          <div className="app-card-header">
            <h2 className="app-card-title">Campaigns</h2>
            <div className="app-tabs">
              <button
                className={`app-tab ${activeTab === 'campaigns' ? 'active' : ''}`}
                onClick={() => setActiveTab('campaigns')}
              >
                Browse
              </button>
              <button
                className={`app-tab ${activeTab === 'create' ? 'active' : ''}`}
                onClick={() => setActiveTab('create')}
              >
                Create
              </button>
              <button
                className={`app-tab ${activeTab === 'contribute' ? 'active' : ''}`}
                onClick={() => setActiveTab('contribute')}
                disabled={selectedCampaignId === null}
                title={selectedCampaignId === null ? 'Select a campaign first' : undefined}
              >
                Contribute
              </button>
              <button
                className={`app-tab ${activeTab === 'me' ? 'active' : ''}`}
                onClick={() => setActiveTab('me')}
                disabled={!address || selectedCampaignId === null}
                title={!address ? 'Connect a wallet first' : selectedCampaignId === null ? 'Select a campaign first' : undefined}
              >
                My Stats
              </button>
            </div>
          </div>

          <div className="app-card-body">
            {activeTab === 'campaigns' && (
              <CampaignList selectedCampaignId={selectedCampaignId} onSelectCampaignId={setSelectedCampaignId} />
            )}

            {activeTab === 'create' && (
              <CreateCampaign
                onCreated={(newId) => {
                  setSelectedCampaignId(newId);
                  setActiveTab('campaigns');
                }}
              />
            )}

            {activeTab === 'contribute' && selectedCampaignId !== null && (
              <ContributeCampaign campaignId={selectedCampaignId} />
            )}

            {activeTab === 'me' && address && selectedCampaignId !== null && (
              <MyCampaignStats campaignId={selectedCampaignId} userAddress={address} />
            )}
          </div>
        </section>
      </main>
    </div>
  );
}

