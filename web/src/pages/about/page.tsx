import { useLocale } from 'use-intl';
import DocumentTitle from '@/components/layout/DocumentTitle';
import PageLayout from '@/components/layout/PageLayout';
import { PROSE_STYLES } from '@/constants/styles';

export default function About() {
  const locale = useLocale();

  // HistActコンテンツ
  const sampleContent = {
    ja: {
      title: 'HistActについて',
      content: `
        <h2>プロジェクトの目的</h2>
        <p>HistActは、デジタル・ヒストリー研究における研究データ管理システムです。歴史研究の過程で生成されるデータ資源と、それを生成・利用する研究「行為（Activity）」の接続に基づく、新しい研究データ管理手法を提供します。</p>

        <h3>主な機能</h3>
        <ul>
          <li><strong>研究行為の記録</strong> - データの作成・編集・分析などの研究行為を構造化して記録</li>
          <li><strong>文脈情報の保存</strong> - データがどのような文脈で作成・利用されたかを記録し活用</li>
          <li><strong>研究プロセス管理</strong> - 誰が・どこで・どの史料を使って何をしたかをたどれるようにし、研究の進め方を見直しやすくする</li>
          <li><strong>GakuNin RDM連携</strong> - GakuNin RDMとの統合による包括的なデータ管理</li>
        </ul>

        <h3>PROVオントロジーとの関係</h3>
        <p>HistActは、W3Cが標準化したPROV（Provenance）オントロジーを基盤として、歴史研究に特化した拡張を行っています。作業の種類として、問いを立てる（Problematizing）、史料の調査・収集（Collecting）、解釈（Interpreting）、叙述（Narrating）などを定義しています。</p>

        <blockquote>
          <p>「研究行為の構造化を軸とする新しい研究データ管理の実現」 - これがHistActのビジョンです。</p>
        </blockquote>

        <h3>開発チーム</h3>
        <p>HistActは、デジタル・ヒストリー研究の専門家とソフトウェアエンジニアによって開発されています。研究者のニーズに応え、使いやすく実用的なシステムの提供を目指しています。</p>

        <h3>技術スタック</h3>
        <p>React と TypeScript で開発した Web アプリケーションで、Cloudflare Workers で動いています。GakuNin RDM のアカウントでログインし、プロジェクトごとにデータを記録します。</p>
        <p>記録したデータの正本はデータベース（PostgreSQL）です。編集の履歴も残ります。データは PROV と HisRePO オントロジーに基づく RDF（Turtle）として書き出せます。RDF の取り込みにも対応しています。</p>
        <p>画面で行える操作は、すべて REST API からも行えます。API キーを発行すれば、スクリプトやコマンドラインから一括登録などができます。</p>
      `
    },
    en: {
      title: 'About HistAct',
      content: `
        <h2>Project Purpose</h2>
        <p>HistAct is a research data management system for digital history research. It provides a new research data management methodology based on the connection between data resources generated in the process of historical research and the research "activities" that generate and use them.</p>

        <h3>Key Features</h3>
        <ul>
          <li><strong>Recording Research Actions</strong> - Structurally record research actions such as data creation, editing, and analysis</li>
          <li><strong>Preserving Context Information</strong> - Record and utilize the context in which data was created and used</li>
          <li><strong>Research Process Management</strong> - Trace who did what, where, and with which sources, so the research process is easier to review</li>
          <li><strong>GakuNin RDM Integration</strong> - Comprehensive data management through integration with GakuNin RDM</li>
        </ul>

        <h3>Relationship with PROV Ontology</h3>
        <p>HistAct is based on the PROV (Provenance) ontology standardized by W3C, with extensions specialized for historical research. Kinds of work include Problematizing, Collecting, Interpreting, and Narrating.</p>

        <blockquote>
          <p>"Realizing new research data management centered on the structuring of research actions" - This is HistAct's vision.</p>
        </blockquote>

        <h3>Development Team</h3>
        <p>HistAct is developed by digital history research experts and software engineers. We aim to provide a user-friendly and practical system that meets researchers' needs.</p>

        <h3>Technology Stack</h3>
        <p>HistAct is a web application built with React and TypeScript, running on Cloudflare Workers. Users sign in with their GakuNin RDM account and record data per project.</p>
        <p>The source of truth is a PostgreSQL database, which also keeps the edit history. Data can be exported as RDF (Turtle) based on the PROV and HisRePO ontologies, and RDF can be imported.</p>
        <p>Every operation available in the UI is also available through the REST API. With an API key, scripts and command-line tools can, for example, register data in bulk.</p>
      `
    }
  };

  const content = sampleContent[locale as keyof typeof sampleContent] || sampleContent.en;
  const breadcrumbItems = [{ title: content.title }];

  return (
    <>
      <DocumentTitle title={content.title} />
      <PageLayout breadcrumbItems={breadcrumbItems} title={content.title}>
        <article className="prose prose-lg dark:prose-invert max-w-none">
          <div
            dangerouslySetInnerHTML={{ __html: content.content }}
            className={PROSE_STYLES}
          />
        </article>
      </PageLayout>
    </>
  );
}
