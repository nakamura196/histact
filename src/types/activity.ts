/**
 * SHACL profile shapes used by the forms and the store.
 * (The list of activity classes that used to live here is now derived from the
 * ontology: src/lib/ontology, docs/ontology/README.md.)
 */

/**
 * SHACL PropertyShape definition
 */
export interface PropertyShape {
  uri: string;
  path: string;
  name: string;
  description?: string | null;
  datatype: string | null;
  nodeKind?: string | null; // e.g. http://www.w3.org/ns/shacl#IRI
  class?: string | null;    // sh:class — expected rdf:type of the linked resource
  minCount: number | null;
  maxCount: number | null;
  order: number | null;
  /** sh:in — fixed choices (「選択肢から選ぶ」). */
  in?: string[];
  /** dash:singleLine — false = multi-line text (「長い文章」). */
  singleLine?: boolean | null;
}

/**
 * SHACL Profile (NodeShape) definition
 */
export interface Profile {
  uri: string;
  label: string;
  targetClass: string;
  properties: PropertyShape[];
}
