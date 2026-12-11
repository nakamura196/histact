/**
 * Shapes of the generated ontology module (src/lib/ontology/generated.ts).
 * See docs/ontology/README.md. Client-safe.
 */

export type LangText = { ja?: string; en?: string };

/** The record groups of HistAct (ResourceKind activity / entity / agent). */
export type OntologyKind = 'activity' | 'entity' | 'agent';

/**
 * Where a term is declared (rdf:type):
 * `hisrepo` ontology/HisRePO.ttl, `proposal` ontology/proposals/*.ttl,
 * `overlay` only ontology/histact-overlay.ttl (terms HistAct uses that no ontology file declares).
 */
export type TermSource = 'hisrepo' | 'proposal' | 'overlay';

export type OntologyClass = {
  iri: string;
  /** skos:prefLabel — the on-screen name (glossary). */
  label?: LangText;
  /** skos:definition — short hint on the kind chooser. */
  hint?: LangText;
  /** rdfs:comment (untagged literals count as English). */
  comment?: LangText;
  /** rdfs:label as written in the ontology (not used for screens). */
  ontologyLabel?: LangText;
  /** skos:hiddenLabel — other names accepted on input (Excel 「種類」). */
  hiddenLabels?: string[];
  /** rdfs:subClassOf (IRIs), as declared in all ontology files. */
  parents: string[];
  /** histact:treeParent — placement in HistAct's class trees where the ontology says nothing. */
  treeParent?: string;
  /** Derived from rdfs:subClassOf / treeParent closure, or histact:kind. null: none of the three. */
  kind: OntologyKind | null;
  /** histact:entityGroup */
  entityGroup?: 'place' | 'file';
  /** histact:chooserGroup / histact:chooserOrder */
  chooser?: { group: string; order: number };
  /** histact:offerAsKind */
  offerAsKind?: true;
  /** histact:browseOrder */
  browseOrder?: number;
  source: TermSource;
  inHisRePO: boolean;
  /** owl:deprecated true */
  deprecated?: true;
  /** dcterms:isReplacedBy (for deprecated terms). */
  replacedBy?: string;
};

export type SuggestedShape = { datatype?: string; nodeKind?: string; class?: string };

export type OntologyProperty = {
  iri: string;
  label?: LangText;
  hint?: LangText;
  comment?: LangText;
  ontologyLabel?: LangText;
  /** rdf:type values (rdf:Property, owl:ObjectProperty, …). */
  propertyTypes: string[];
  /** rdfs:subPropertyOf */
  parents: string[];
  domains: string[];
  ranges: string[];
  /** histact:isDate */
  isDate?: true;
  /** For a date property: the property that keeps its written text (hisrepo:startedAtTimeText). */
  dateTextProperty?: string;
  /** For a written-text property: the date property it belongs to. */
  dateOf?: string;
  /** histact:predicateListOrder + suggested shape. */
  predicateList?: { order: number; suggested: SuggestedShape };
  source: TermSource;
  inHisRePO: boolean;
  deprecated?: true;
  replacedBy?: string;
};

export type OntologyFileInfo = { file: string; sha256: string };

export type OntologySources = {
  hisrepo: OntologyFileInfo & {
    url: string;
    commit: string | null;
    commitDate: string | null;
    fetchedAt: string | null;
  };
  overlay: OntologyFileInfo;
  proposals: OntologyFileInfo[];
};
