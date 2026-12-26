import { fixtures } from '../evaluation/fixtures.ts';
import { prepare, trainBaseline, queryJev, summarize } from '../evaluation/classifier.ts';

const args = process.argv.slice(2);
if (args.some((arg) => arg !== '--live'))
  throw new Error('Usage: node scripts/evaluate-classifier.ts [--live]');
const live = args.includes('--live');
if (live && !process.env.TYPESAFE_API_KEY) {
  console.error('TYPESAFE_API_KEY is required for --live. No request was sent.');
  process.exit(1);
}
const score = trainBaseline(fixtures);
const rows = [];
for (const sample of fixtures.filter((row) => row.split === 'eval')) {
  const prepared = prepare(sample.source);
  const baseline = score(sample.source);
  const jev = live
    ? await queryJev(sample.source, {
        apiKey: process.env.TYPESAFE_API_KEY,
        model: process.env.JEV_MODEL || 'jev-1.14.0',
      })
    : ({ status: 'not-run', score: null } as const);
  const combined =
    baseline.status === 'ok' && jev.status === 'ok'
      ? { status: 'ok', score: (baseline.score + jev.score) / 2 }
      : { status: 'not-comparable', score: null };
  rows.push({
    id: sample.id,
    group: sample.group,
    label: sample.label,
    tags: sample.tags,
    sourceHash: prepared.sourceHash,
    baseline,
    jev,
    combined,
  });
}
console.log(
  JSON.stringify(
    {
      mode: live ? 'live' : 'offline',
      corpus: 'engineering-fixtures-v1',
      warning:
        'Tiny engineering fixtures; labels require review. Scores and threshold are not publication rules. Correlated derived examples are not independent evidence.',
      policy:
        'Include text in headings/quotes; exclude explicit modern spans and code; keep ranges separate. Provisional, not a product requirement.',
      summary: {
        baseline: summarize(rows, 'baseline'),
        jev: summarize(rows, 'jev'),
        combined: summarize(rows, 'combined'),
      },
      rows,
    },
    null,
    2,
  ),
);
