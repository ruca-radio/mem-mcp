#!/usr/bin/env tsx
import { initializeStorageProvider } from '../src/config/storage.js';
import { KnowledgeGraphManager } from '../src/KnowledgeGraphManager.js';

type Args = {
  accounts: number;
  campaignsPerAccount: number;
  adGroupsPerCampaign: number;
  keywordsPerAdGroup: number;
  adsPerAdGroup: number;
};

function parseArgs(): Args {
  const get = (flag: string, def: number) => {
    const idx = process.argv.indexOf(`--${flag}`);
    if (idx !== -1 && process.argv[idx + 1]) return parseInt(process.argv[idx + 1], 10);
    return def;
  };
  return {
    accounts: get('accounts', 1),
    campaignsPerAccount: get('campaigns', 5),
    adGroupsPerCampaign: get('adgroups', 5),
    keywordsPerAdGroup: get('keywords', 50),
    adsPerAdGroup: get('ads', 10),
  };
}

function randPick<T>(arr: T[]): T { return arr[Math.floor(Math.random() * arr.length)]; }
function slug(s: string) { return s.toLowerCase().replace(/[^a-z0-9]+/g, '-'); }

async function main() {
  const cfg = parseArgs();
  const storage = initializeStorageProvider();
  const kg = new KnowledgeGraphManager({ storageProvider: storage });

  const entities: Array<{ name: string; entityType: string; observations?: string[] }>= [];
  const relations: Array<{ from: string; to: string; relationType: string }>= [];

  const themes = ['brand', 'promo', 'feature', 'benefit', 'seasonal'];
  const intents = ['buy', 'compare', 'learn', 'near me', 'cheap'];

  for (let a = 1; a <= cfg.accounts; a++) {
    const account = `Account:${a.toString().padStart(3,'0')}`;
    entities.push({ name: account, entityType: 'Account', observations: ['currency: USD'] });

    for (let c = 1; c <= cfg.campaignsPerAccount; c++) {
      const campaign = `${account}/Campaign:${c.toString().padStart(3,'0')}`;
      entities.push({ name: campaign, entityType: 'Campaign', observations: [
        `objective: sales`, `theme:${randPick(themes)}`] });
      relations.push({ from: account, to: campaign, relationType: 'HAS_CAMPAIGN' });

      for (let g = 1; g <= cfg.adGroupsPerCampaign; g++) {
        const adGroup = `${campaign}/AdGroup:${g.toString().padStart(3,'0')}`;
        entities.push({ name: adGroup, entityType: 'AdGroup', observations: [
          `bidding: tCPA`, `audience:${randPick(['all','remarketing','in-market'])}`] });
        relations.push({ from: campaign, to: adGroup, relationType: 'HAS_AD_GROUP' });

        // Keywords
        for (let k = 1; k <= cfg.keywordsPerAdGroup; k++) {
          const kwText = `${randPick(['best','top','buy','compare'])} ${randPick(['software','tool','platform'])} ${randPick(intents)}`.trim();
          const keyword = `${adGroup}/Keyword:${slug(kwText)}-${k}`;
          entities.push({ name: keyword, entityType: 'Keyword', observations: [
            `matchType:${randPick(['exact','phrase','broad'])}`, `text:${kwText}`] });
          relations.push({ from: adGroup, to: keyword, relationType: 'TARGETS_KEYWORD' });
        }

        // Ads
        for (let ad = 1; ad <= cfg.adsPerAdGroup; ad++) {
          const adAsset = `${adGroup}/Ad:${ad.toString().padStart(3,'0')}`;
          entities.push({ name: adAsset, entityType: 'AdAsset', observations: [
            `headline:${randPick(['Save Big Today','Official Site','Trusted by Teams'])}`,
            `desc:${randPick(['Fast, reliable, simple','Boost performance','Try free'])}`,
            `lp:/${slug(randPick(['pricing','features','compare','demo']))}`
          ]});
          relations.push({ from: adGroup, to: adAsset, relationType: 'HAS_AD' });
        }
      }
    }
  }

  console.error(`[seed] Upserting ${entities.length} entities ...`);
  await kg.bulkUpsertEntities(entities);

  console.error(`[seed] Upserting ${relations.length} relations ...`);
  await kg.bulkUpsertRelations(relations);

  console.log(JSON.stringify({ ok: true, entities: entities.length, relations: relations.length }, null, 2));
}

main().catch((err) => {
  console.error('[seed] failed', err);
  process.exit(1);
});

