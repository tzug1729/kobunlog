// Small, source-separated engineering fixtures, not a validated language corpus.
// Only original public-domain text is excerpted, never modern notes/translations.
export const fixtures = [
  {
    id: 'hojoki-train',
    split: 'train',
    group: 'hojoki',
    label: 'classical',
    tags: ['prose'],
    source:
      '行く川のながれは絕えずして、しかも本の水にあらず。よどみに浮ぶうたかたは、かつ消えかつ結びて久しくとゞまることなし。世の中にある人とすみかと、またかくの如し。',
    provenance: {
      author: '鴨長明',
      work: '方丈記・國文大觀',
      url: 'https://ja.wikisource.org/wiki/Page:Kokubun_taikan_09_part2.djvu/43',
      origin: 'public-domain-original',
    },
  },
  {
    id: 'modern-train',
    split: 'train',
    group: 'authored-modern-train',
    label: 'other',
    tags: ['modern'],
    source:
      '今日は学校に行きました。帰りに友達と話して楽しかったです。明日は新しいパソコンでブログを書こうと思っています。画像のアップロードとログイン機能を作ります。',
    provenance: { work: 'この評価のために作成した現代語', origin: 'project-authored' },
  },
  {
    id: 'tsurezure-prose',
    split: 'eval',
    group: 'tsurezure',
    label: 'classical',
    tags: ['prose'],
    source:
      'つれづれなるまゝに、日ぐらし硯にむかひて、心にうつりゆくよしなしごとを、そこはかとなく書きつくれば、あやしうこそものぐるほしけれ。',
    provenance: {
      author: '吉田兼好',
      work: '徒然草・國文大觀・序段',
      url: 'https://ja.wikisource.org/wiki/徒然草_(國文大觀)',
      origin: 'public-domain-original',
    },
  },
  {
    id: 'tsurezure-no-punctuation',
    split: 'eval',
    group: 'tsurezure',
    label: 'classical',
    tags: ['no-punctuation', 'derived'],
    source:
      'つれづれなるまゝに日ぐらし硯にむかひて心にうつりゆくよしなしごとをそこはかとなく書きつくればあやしうこそものぐるほしけれ',
    provenance: {
      work: '徒然草・上記序段から句読点だけを除去した派生例',
      url: 'https://ja.wikisource.org/wiki/徒然草_(國文大觀)',
      origin: 'derived-public-domain-original',
    },
  },
  {
    id: 'modern-eval',
    split: 'eval',
    group: 'authored-modern-eval',
    label: 'other',
    tags: ['modern'],
    source: 'お昼に買ったパンがおいしかったので、また同じ店に行きたいです。',
    provenance: { origin: 'project-authored' },
  },
  {
    id: 'proper-name',
    split: 'eval',
    group: 'authored-proper-name',
    label: 'other',
    tags: ['proper-name', 'boundary'],
    source: '今日、スマートフォンでYouTubeを見たり。',
    provenance: { origin: 'project-authored', note: '語尾だけ古風でも現代語彙を含む反例候補' },
  },
  {
    id: 'short',
    split: 'eval',
    group: 'authored-short',
    label: null,
    tags: ['short', 'boundary'],
    source: 'あはれ',
    provenance: {
      origin: 'project-authored',
      note: '短文の公開可否・最低字数が未決のため正解ラベルを付けない',
    },
  },
  {
    id: 'verse',
    split: 'eval',
    group: 'authored-verse',
    label: null,
    tags: ['verse', 'boundary'],
    source: '秋の野に\n風の音のみ\n聞こゆなり',
    provenance: {
      origin: 'project-authored',
      note: '自作の詩歌風例。専門家未確認、音数の正否を保証しない',
    },
  },
  {
    id: 'excluded-modern',
    split: 'eval',
    group: 'authored-exclusion',
    label: null,
    tags: ['exclusion'],
    source: '%%ここだけ現代語です。%%',
    provenance: { origin: 'project-authored' },
  },
  {
    id: 'mixed',
    split: 'eval',
    group: 'authored-mixed',
    label: 'other',
    tags: ['mixed'],
    source: '風の音、いとあはれなり。今日はパソコンの調子が悪いです。',
    provenance: { origin: 'project-authored' },
  },
] as const;
