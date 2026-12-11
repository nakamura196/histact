export const SITE_CONFIG = {
  name: {
    ja: 'HistAct',
    en: 'HistAct',
  },
  description: {
    ja: 'デジタル・ヒストリー研究支援「行為」の構造化を軸とする研究データ管理システム',
    en: 'Research Data Management System for Digital History based on Structured Research Activities',
  },
  url: process.env.SITE_URL || 'https://example.com',
  ogImage: {
    ja: '/ogp-ja.svg',
    en: '/ogp-en.svg',
  },
  twitter: {
    card: 'summary_large_image',
    site: '@yoursite',
    creator: '@yourcreator',
  },
} as const;

export const getMetadata = (locale: 'ja' | 'en') => {
  const title = SITE_CONFIG.name[locale];
  const description = SITE_CONFIG.description[locale];
  const ogImage = SITE_CONFIG.ogImage[locale];

  return {
    title: {
      default: title,
      template: `%s | ${title}`,
    },
    description,
    metadataBase: new URL(SITE_CONFIG.url),
    openGraph: {
      title,
      description,
      url: SITE_CONFIG.url,
      siteName: title,
      images: [
        {
          url: ogImage,
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
      locale: locale === 'ja' ? 'ja_JP' : 'en_US',
      type: 'website',
    },
    twitter: {
      card: SITE_CONFIG.twitter.card,
      title,
      description,
      site: SITE_CONFIG.twitter.site,
      creator: SITE_CONFIG.twitter.creator,
      images: [ogImage],
    },
    alternates: {
      canonical: SITE_CONFIG.url,
      languages: {
        'ja': `${SITE_CONFIG.url}/ja`,
        'en': `${SITE_CONFIG.url}/en`,
      },
    },
  };
};
