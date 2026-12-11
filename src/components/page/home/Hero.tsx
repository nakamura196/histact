import { FaDatabase, FaSave, FaCogs } from 'react-icons/fa';
import { Link } from '@/i18n/routing';
import { useTranslations } from 'use-intl';
import { AuthButton } from '@/components/layout/AuthButton';

export default function Hero() {
  const t = useTranslations('HomePage');

  return (
    <section className="relative min-h-[80vh] flex items-center">
      {/* 背景のグラデーション */}
      <div className="absolute inset-0 z-0 bg-gradient-to-br from-blue-900 via-indigo-900 to-purple-900 dark:from-blue-950 dark:via-indigo-950 dark:to-purple-950">
        <div className="absolute inset-0 bg-black/20 dark:bg-black/40" />
      </div>

      {/* コンテンツ */}
      <div className="relative z-10 w-full">
        <div className="container mx-auto px-4 py-16 md:py-24">
          <div className="max-w-4xl mx-auto text-center">
            {/* タイトル */}
            <h1 className="text-5xl md:text-6xl lg:text-7xl font-bold mb-2 text-white">
              HistAct
            </h1>
            <p className="text-xl md:text-2xl text-blue-100 mb-6">
              {t('subtitle')}
            </p>

            {/* メインメッセージ */}
            <div className="mb-4">
              <h2 className="text-2xl md:text-3xl lg:text-4xl font-bold text-white leading-tight">
                {t('mainTitle')}
              </h2>
            </div>
            
            {/* 説明 */}
            <p className="text-lg md:text-xl text-gray-200 dark:text-gray-300 mb-4 max-w-3xl mx-auto leading-relaxed">
              {t('description')}
            </p>
            {/* Visitors: sign in (signed-in users see their projects on this page instead) */}
            <div className="mb-12 flex flex-col items-center gap-3">
              <p className="text-base text-blue-50">{t('cta.description')}</p>
              <AuthButton />
              <Link href="/about" className="text-sm text-blue-100 underline min-h-11 inline-flex items-center">
                {t('aboutLink')}
              </Link>
            </div>

            {/* 3つの特徴 */}
            <div className="grid md:grid-cols-3 gap-6 mb-12">
              <div className="bg-white/10 dark:bg-white/5 backdrop-blur-sm rounded-lg p-6 hover:bg-white/20 dark:hover:bg-white/10 transition-colors">
                <div className="flex justify-center mb-4">
                  <FaDatabase className="text-4xl text-blue-300" />
                </div>
                <h3 className="text-xl font-semibold text-white mb-2">
                  {t('features.recording.title')}
                </h3>
                <p className="text-gray-100 dark:text-gray-200">
                  {t('features.recording.description')}
                </p>
              </div>

              <div className="bg-white/10 dark:bg-white/5 backdrop-blur-sm rounded-lg p-6 hover:bg-white/20 dark:hover:bg-white/10 transition-colors">
                <div className="flex justify-center mb-4">
                  <FaSave className="text-4xl text-green-300" />
                </div>
                <h3 className="text-xl font-semibold text-white mb-2">
                  {t('features.context.title')}
                </h3>
                <p className="text-gray-100 dark:text-gray-200">
                  {t('features.context.description')}
                </p>
              </div>

              <div className="bg-white/10 dark:bg-white/5 backdrop-blur-sm rounded-lg p-6 hover:bg-white/20 dark:hover:bg-white/10 transition-colors">
                <div className="flex justify-center mb-4">
                  <FaCogs className="text-4xl text-purple-300" />
                </div>
                <h3 className="text-xl font-semibold text-white mb-2">
                  {t('features.process.title')}
                </h3>
                <p className="text-gray-100 dark:text-gray-200">
                  {t('features.process.description')}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}