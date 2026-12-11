import { useLocale } from 'use-intl';
import DocumentTitle from '@/components/layout/DocumentTitle';
import PageLayout from '@/components/layout/PageLayout';
import SwaggerViewer from './SwaggerViewer';

const TEXT = {
  ja: {
    title: 'API リファレンス',
    description: 'HistAct の API（OpenAPI 3.1）。API キーを使えば CLI やスクリプトからも操作できます。',
    lead: 'API キーはプロフィール画面で発行できます。CLI の使い方と認証の注意は docs/api/README.md を参照してください。',
  },
  en: {
    title: 'API reference',
    description: 'HistAct API (OpenAPI 3.1). With an API key you can operate it from the CLI or scripts.',
    lead: 'Create an API key on your profile page. See docs/api/README.md for the CLI and authentication notes.',
  },
};

export default function ApiDocsPage() {
  const locale = useLocale();
  const t = TEXT[locale as 'ja' | 'en'] ?? TEXT.ja;
  return (
    <PageLayout breadcrumbItems={[{ title: t.title }]} title={t.title} fluid>
      <DocumentTitle title={t.title} />
      <p className="mb-2 text-sm text-gray-600 dark:text-gray-400">{t.lead}</p>
      <p className="mb-6 text-sm">
        <a href="/api/openapi.json" className="text-blue-600 underline dark:text-blue-400">
          /api/openapi.json
        </a>
      </p>
      <SwaggerViewer url="/api/openapi.json" />
    </PageLayout>
  );
}
