# 画面の文言（翻訳ファイル）

画面に出る文言は、ここの JSON に日本語 (`ja/`) と英語 (`en/`) の組で置く。
コンポーネントに日本語や英語を直接書かない（読み上げ用の `aria-label` や `title` も同じ）。

## ファイルの分け方

`src/messages/<locale>/<area>.json` を画面のまとまりごとに置く。
読み込み時にすべて結合される（`src/i18n/request.ts`）。

| ファイル | 名前空間 | 画面 |
|---|---|---|
| `core.json` | `Common` `Auth` `ProfilePage` `ResourceKinds` | 共通、サインイン、プロフィール |
| `nav.json` | `SiteHeader` `ProjectNav` `Footer` | 上部のバー、プロジェクトのメニュー、フッター |
| `browse.json` | `Browse` `Timeline` `SearchPage` | 種類別の一覧、年表、検索 |
| `structure.json` | `Structure` | 研究の構造（段階・論証・プロセス図） |
| `explore.json` | `Explore` | 複数プロジェクトの横断検索・比較 |
| `home.json` | `HomePage` `ProjectList` | トップ、参加しているプロジェクト |
| `developer.json` | `Files` `ApiDocsPage` | ファイル（ストレージ）、API ドキュメント |
| `bibliography.json` | `FormsBibliography` | 記録の入力欄の上の「DOI・ISBN から入力」 |

- JSON の一番上のキーが名前空間。**同じ名前空間を 2 つのファイルに書くと起動時にエラーになる**
  （別々の作業で同じファイルを取り合わないための決まり）
- 新しい画面は新しいファイルと新しい名前空間を作る。既存の名前空間に足すのは、その画面の担当だけ
- `ja` と `en` は必ず同じキーを持たせる

## 用語は glossary が決める

「作業の記録」「史料・成果物」「人・組織」「記録の種類」などの**概念の呼び名は、
翻訳ファイルではなく `src/lib/ui/glossary.ts` から取る**（`KIND_TERMS` `CLASS_TERMS`
`PREDICATE_TERMS` `UI_TERMS`）。メニュー・一覧・年表・検索・フォームが同じ言葉になるようにするため。
翻訳ファイルには、その画面にしか出ない文（見出し、説明、ボタン）を置き、
概念名は `{kind}` などの差し込みで受け取る。

```tsx
const t = useTranslations('Browse');
const locale = asLocale(useLocale());
t('newRecord', { kind: KIND_TERMS.activity.one[locale] }); // 「作業を記録する」
```

## 内部名・識別子

`prov:used` のような内部名、IRI、トリプル数は「詳しい表示」のときだけ出す
（`src/lib/ui/advanced-mode.tsx` の `useAdvancedMode()` / `<Advanced>`）。
