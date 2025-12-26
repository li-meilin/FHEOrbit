// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint128, externalEuint128} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title FHEOrbit Fundraiser
/// @author FHEOrbit
/// @notice Encrypted accounting for crowdfunding-style ETH campaigns using Zama FHEVM.
/// @dev ETH transfers are public; only the recorded contribution amounts and points are stored encrypted.
contract FHEOrbitFundraiser is ZamaEthereumConfig {
    /// @notice Points awarded per 1 ETH contributed.
    uint256 public constant POINTS_PER_ETH = 1000;
    /// @notice 1 ETH expressed in wei (fits in uint64).
    uint64 public constant WEI_PER_ETH_U64 = 1e18;

    struct Campaign {
        address creator;
        bool ended;
        uint256 targetWei;
        uint256 endTime;
        uint256 raisedWei;
        uint256 balanceWei;
        string name;
        euint128 encryptedRaisedWei;
    }

    Campaign[] private _campaigns;
    mapping(uint256 campaignId => mapping(address contributor => euint128)) private _contributionsWei;
    mapping(uint256 campaignId => mapping(address contributor => euint128)) private _points;

    // solhint-disable gas-indexed-events
    /// @notice Emitted when a new campaign is created.
    /// @param campaignId The campaign id.
    /// @param creator The campaign creator.
    /// @param name The campaign name.
    /// @param targetWei The target amount in wei.
    /// @param endTime The end timestamp (seconds).
    event CampaignCreated(
        uint256 indexed campaignId,
        address indexed creator,
        string name,
        uint256 targetWei,
        uint256 endTime
    );
    // solhint-enable gas-indexed-events

    /// @notice Emitted when a contribution is received.
    /// @param campaignId The campaign id.
    /// @param contributor The contributor address.
    /// @param valueWei The ETH value in wei.
    event ContributionReceived(uint256 indexed campaignId, address indexed contributor, uint256 indexed valueWei);

    /// @notice Emitted when a campaign is ended.
    /// @param campaignId The campaign id.
    event CampaignEnded(uint256 indexed campaignId);

    /// @notice Emitted when funds are withdrawn by the creator.
    /// @param campaignId The campaign id.
    /// @param creator The campaign creator.
    /// @param amountWei The amount withdrawn in wei.
    event Withdrawn(uint256 indexed campaignId, address indexed creator, uint256 indexed amountWei);

    error CampaignNotFound(uint256 campaignId);
    error NotCampaignCreator();
    error InvalidTarget();
    error InvalidEndTime();
    error CampaignNotActive();
    error CampaignAlreadyEnded();
    error ZeroValue();
    error DirectETHNotAccepted();
    error WithdrawalFailed();

    /// @notice Returns the number of campaigns created so far.
    /// @return The campaign count.
    function campaignCount() external view returns (uint256) {
        return _campaigns.length;
    }

    /// @notice Returns campaign details.
    /// @param campaignId The campaign id.
    /// @return creator The campaign creator.
    /// @return name The campaign name.
    /// @return targetWei The fundraising target in wei.
    /// @return endTime The end timestamp (seconds).
    /// @return ended Whether the campaign was manually ended.
    /// @return raisedWei Total ETH received (public).
    /// @return balanceWei ETH currently withdrawable by the creator (public).
    function getCampaign(
        uint256 campaignId
    )
        external
        view
        returns (
            address creator,
            string memory name,
            uint256 targetWei,
            uint256 endTime,
            bool ended,
            uint256 raisedWei,
            uint256 balanceWei
        )
    {
        Campaign storage c = _campaign(campaignId);
        return (c.creator, c.name, c.targetWei, c.endTime, c.ended, c.raisedWei, c.balanceWei);
    }

    /// @notice Returns the encrypted total raised (in wei) for a campaign.
    /// @param campaignId The campaign id.
    /// @return The encrypted total raised in wei.
    function getEncryptedTotalRaisedWei(uint256 campaignId) external view returns (euint128) {
        return _campaign(campaignId).encryptedRaisedWei;
    }

    /// @notice Returns a contributor's encrypted contribution (in wei) for a campaign.
    /// @param campaignId The campaign id.
    /// @param contributor The contributor address.
    /// @return The encrypted contribution in wei.
    function getEncryptedContributionWei(uint256 campaignId, address contributor) external view returns (euint128) {
        _requireCampaignExists(campaignId);
        return _contributionsWei[campaignId][contributor];
    }

    /// @notice Returns a contributor's encrypted points for a campaign.
    /// @param campaignId The campaign id.
    /// @param contributor The contributor address.
    /// @return The encrypted points.
    function getEncryptedPoints(uint256 campaignId, address contributor) external view returns (euint128) {
        _requireCampaignExists(campaignId);
        return _points[campaignId][contributor];
    }

    /// @notice Creates a new campaign.
    /// @param name Campaign name.
    /// @param targetWei Target amount in wei.
    /// @param endTime End timestamp (seconds).
    /// @return The created campaign id.
    function createCampaign(string calldata name, uint256 targetWei, uint256 endTime) external returns (uint256) {
        if (targetWei == 0) revert InvalidTarget();
        if (!(endTime > block.timestamp)) revert InvalidEndTime();

        uint256 campaignId = _campaigns.length;
        Campaign storage c = _campaigns.push();
        c.creator = msg.sender;
        c.ended = false;
        c.name = name;
        c.targetWei = targetWei;
        c.endTime = endTime;

        emit CampaignCreated(campaignId, msg.sender, name, targetWei, endTime);
        return campaignId;
    }

    /// @notice Contributes ETH to a campaign and updates encrypted accounting.
    /// @param campaignId The campaign id.
    /// @param encryptedAmountWei Encrypted contribution amount (wei).
    /// @param inputProof Zama input proof for `encryptedAmountWei`.
    function contribute(
        uint256 campaignId,
        externalEuint128 encryptedAmountWei,
        bytes calldata inputProof
    ) external payable {
        if (msg.value == 0) revert ZeroValue();

        Campaign storage c = _campaign(campaignId);
        if (c.ended || !(block.timestamp < c.endTime)) revert CampaignNotActive();

        euint128 amountWei = FHE.fromExternal(encryptedAmountWei, inputProof);

        _contributionsWei[campaignId][msg.sender] = FHE.add(_contributionsWei[campaignId][msg.sender], amountWei);
        _points[campaignId][msg.sender] = FHE.add(_points[campaignId][msg.sender], _pointsFromWei(amountWei));
        c.encryptedRaisedWei = FHE.add(c.encryptedRaisedWei, amountWei);

        c.raisedWei += msg.value;
        c.balanceWei += msg.value;

        FHE.allowThis(_contributionsWei[campaignId][msg.sender]);
        FHE.allow(_contributionsWei[campaignId][msg.sender], msg.sender);

        FHE.allowThis(_points[campaignId][msg.sender]);
        FHE.allow(_points[campaignId][msg.sender], msg.sender);

        FHE.allowThis(c.encryptedRaisedWei);
        FHE.allow(c.encryptedRaisedWei, c.creator);

        emit ContributionReceived(campaignId, msg.sender, msg.value);
    }

    /// @notice Ends a campaign early (creator only).
    /// @param campaignId The campaign id.
    function endCampaign(uint256 campaignId) external {
        Campaign storage c = _campaign(campaignId);
        if (msg.sender != c.creator) revert NotCampaignCreator();
        if (c.ended) revert CampaignAlreadyEnded();
        c.ended = true;
        emit CampaignEnded(campaignId);
    }

    /// @notice Withdraws all campaign ETH to the creator (creator only).
    /// @param campaignId The campaign id.
    function withdraw(uint256 campaignId) external {
        Campaign storage c = _campaign(campaignId);
        if (msg.sender != c.creator) revert NotCampaignCreator();
        bool timeReached = !(block.timestamp < c.endTime);
        if (!(c.ended || timeReached)) revert CampaignNotActive();

        if (!c.ended) {
            c.ended = true;
            emit CampaignEnded(campaignId);
        }

        uint256 amountWei = c.balanceWei;
        c.balanceWei = 0;

        (bool ok, ) = c.creator.call{value: amountWei}("");
        if (!ok) revert WithdrawalFailed();
        emit Withdrawn(campaignId, c.creator, amountWei);
    }

    /// @notice Rejects direct ETH transfers. Use `contribute` instead.
    receive() external payable {
        revert DirectETHNotAccepted();
    }

    /// @notice Calculates points from an encrypted wei amount.
    /// @param amountWei Encrypted contribution amount in wei.
    /// @return Encrypted points.
    function _pointsFromWei(euint128 amountWei) private returns (euint128) {
        euint128 scaled = FHE.mul(amountWei, uint64(POINTS_PER_ETH));
        return FHE.div(scaled, WEI_PER_ETH_U64);
    }

    /// @notice Reverts if a campaign does not exist.
    /// @param campaignId The campaign id.
    function _requireCampaignExists(uint256 campaignId) private view {
        if (!(campaignId < _campaigns.length)) revert CampaignNotFound(campaignId);
    }

    /// @notice Returns storage pointer to a campaign.
    /// @param campaignId The campaign id.
    /// @return The campaign storage reference.
    function _campaign(uint256 campaignId) private view returns (Campaign storage) {
        _requireCampaignExists(campaignId);
        return _campaigns[campaignId];
    }
}
