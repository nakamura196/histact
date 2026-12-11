#!/usr/bin/env node

const fs = require('fs');
const path = require('path');

/**
 * Script to generate SHACL shapes from exported field definitions
 *
 * This script reads the JSON output from export-field-definitions.js
 * and generates SHACL (Shapes Constraint Language) RDF/Turtle files
 * that can be used to validate RDF data structures.
 *
 * Usage:
 *   npm run generate-shacl                    # Generate shapes for all content types
 *   npm run generate-shacl hisrespo_collecting # Generate shapes for specific content type
 */

// Mapping from Drupal field types to SHACL datatype constraints
const FIELD_TYPE_TO_XSD = {
  'boolean': 'xsd:boolean',
  'integer': 'xsd:integer',
  'decimal': 'xsd:decimal',
  'float': 'xsd:float',
  'string': 'xsd:string',
  'string_long': 'xsd:string',
  'text': 'xsd:string',
  'text_long': 'xsd:string',
  'text_with_summary': 'xsd:string',
  'datetime': 'xsd:dateTime',
  'timestamp': 'xsd:dateTime',
  'list_string': 'xsd:string',
  'list_integer': 'xsd:integer',
  'link': 'xsd:anyURI',
};

/**
 * Namespaces. `hisrepo:` MUST be the HisRePO.ttl namespace used by the
 * ontology and by the data (and by src/lib/rdf/terms.ts NS.hisrepo).
 * Older output used https://hisrepo.ndl.go.jp/ontology#, which matches no
 * class or property of HisRePO.ttl, so shapes never applied to real data.
 */
const HISREPO_NS = 'https://github.com/HisRePOnto/HisRePOnto/blob/main/HisRePO.ttl#';
const PREFIX_LINES = [
  '@prefix sh: <http://www.w3.org/ns/shacl#> .',
  '@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .',
  '@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .',
  '@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .',
  `@prefix hisrepo: <${HISREPO_NS}> .`,
  '@prefix prov: <http://www.w3.org/ns/prov#> .',
  '@prefix schema: <http://schema.org/> .',
  '@prefix shape: <urn:hisrepo-shape:> .',
];

/**
 * Drupal machine names are lowercase; RDF local names are case-sensitive.
 * Map the lowercase form to the term actually defined by each vocabulary.
 */
const KNOWN_TERMS = {
  hisrepo: [
    // classes (HisRePO.ttl)
    'Problematizing', 'Collecting', 'Interpreting', 'SourceEditing', 'Extracting', 'Colligating', 'Narrating',
    'Source', 'PrimarySource', 'SecondarySource', 'Question', 'HistoricalKnowledge', 'HistoricalDescription',
    'Colligation', 'ColligationType', 'AsAResult', 'Enables', 'Hence', 'Specific',
    // properties (HisRePO.ttl)
    'appliedMethod', 'appliedAlgorithm', 'citing', 'satisfies', 'source', 'target', 'interpretation', 'hasNarratFormat',
  ],
  prov: [
    'Activity', 'Entity', 'Agent', 'Person', 'Organization', 'SoftwareAgent', 'Collection', 'Location',
    'used', 'generated', 'startedAtTime', 'endedAtTime', 'wasAssociatedWith', 'wasInfluencedBy', 'atLocation',
    'hadMember', 'wasGeneratedBy', 'wasDerivedFrom', 'wasAttributedTo',
  ],
  schema: ['Book', 'ScholarlyArticle', 'Article', 'instrument', 'audience', 'inLanguage', 'url', 'description'],
};

/** Drupal names that differ from the ontology term beyond letter case. */
const ALIASES = {
  'hisrepo:narrativeformat': 'hisrepo:hasNarratFormat',
  'prov:had_member': 'prov:hadMember',
  // The Drupal content type is named "prov:SourceEditing", but the class is HisRePO's.
  'prov:sourceediting': 'hisrepo:SourceEditing',
  // Drupal's generic "body" text has no HisRePO term; use schema:description.
  'hisrepo:body': 'schema:description',
};

const unknownTerms = new Set();

/** "prov:endedattime" -> "prov:endedAtTime"; unknown terms are kept and reported. */
function canonicalTerm(curie) {
  const aliased = ALIASES[curie.toLowerCase()] || curie;
  const [prefix, local] = aliased.split(':');
  const match = (KNOWN_TERMS[prefix] || []).find((t) => t.toLowerCase() === local.toLowerCase());
  if (match) return `${prefix}:${match}`;
  unknownTerms.add(aliased);
  return aliased;
}

/**
 * Class for a Drupal content type. The content type name carries it
 * ("hisrepo:Narrating", "hisrespo:Collecting" [sic]); plain names such as
 * "記事" fall back to hisrepo:<PascalCaseId> and are reported as unknown.
 */
function contentTypeClass(contentTypeId, contentTypeName) {
  const m = /^\s*(hisrepo|hisrespo|prov|schema):([A-Za-z]\w*)\s*$/.exec(contentTypeName || '');
  if (m) return canonicalTerm(`${m[1] === 'hisrespo' ? 'hisrepo' : m[1]}:${m[2]}`);
  const parts = contentTypeId.split('_');
  if (KNOWN_TERMS[parts[0]] && parts.length > 1) return canonicalTerm(`${parts[0]}:${parts.slice(1).join('_')}`);
  return canonicalTerm(`hisrepo:${parts.map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join('')}`);
}

/** bundle id -> class CURIE, filled from all-content-types-fields.json when available. */
const bundleClasses = {};

/**
 * Escape special characters for Turtle/TTL string literals
 */
function escapeTurtleString(str) {
  if (!str) return '';
  return str
    .replace(/\\/g, '\\\\')  // Backslash must be first
    .replace(/"/g, '\\"')    // Double quote
    .replace(/\n/g, '\\n')   // Newline
    .replace(/\r/g, '\\r')   // Carriage return
    .replace(/\t/g, '\\t');  // Tab
}

/**
 * Convert Drupal field name to RDF property URI
 */
function fieldNameToPropertyUri(fieldName) {
  // If it starts with field_field_, it's a duplicated prefix, clean it up
  let cleanName = fieldName.replace(/^field_field_/, 'field_');

  // If it starts with field_, remove that prefix
  cleanName = cleanName.replace(/^field_/, '');

  // If it contains namespace prefix (like prov_, hisrepo_, schema_), convert to URI
  if (cleanName.includes('_')) {
    const parts = cleanName.split('_');
    // Check if first part looks like a namespace prefix
    const knownPrefixes = ['prov', 'hisrepo', 'schema', 'rdfs', 'rdf', 'dcterms', 'foaf'];
    if (knownPrefixes.includes(parts[0])) {
      const namespace = parts[0];
      const property = parts.slice(1).join('_');
      return canonicalTerm(`${namespace}:${property}`);
    }
  }

  // Otherwise, use default namespace
  return canonicalTerm(`hisrepo:${cleanName}`);
}

/**
 * Generate SHACL property shape for a field
 */
function generatePropertyShape(field, indent = '  ') {
  const lines = [];
  const propertyUri = fieldNameToPropertyUri(field.fieldName);

  lines.push(`${indent}[`);
  lines.push(`${indent}  sh:path ${propertyUri} ;`);
  lines.push(`${indent}  sh:name "${escapeTurtleString(field.label)}" ;`);

  if (field.description) {
    lines.push(`${indent}  sh:description "${escapeTurtleString(field.description)}" ;`);
  }

  // Add datatype constraint for non-entity-reference fields
  if (!field.isEntityReference) {
    const xsdType = FIELD_TYPE_TO_XSD[field.fieldType];
    if (xsdType) {
      lines.push(`${indent}  sh:datatype ${xsdType} ;`);
    }
  }

  // Add node constraint for entity references
  if (field.isEntityReference) {
    lines.push(`${indent}  sh:nodeKind sh:IRI ;`);

    // If we know the target bundles, we can be more specific
    if (field.targetBundles && Object.keys(field.targetBundles).length > 0) {
      const targetTypes = Object.keys(field.targetBundles);
      const classes = targetTypes.map((b) => bundleClasses[b]).filter(Boolean);
      if (targetTypes.length === 1 && classes.length === 1) {
        lines.push(`${indent}  sh:class ${classes[0]} ;`);
      } else {
        // SHACL has no plain "one of these classes"; sh:or would break simple form generation.
        lines.push(`${indent}  # Target types: ${classes.length === targetTypes.length ? classes.join(', ') : targetTypes.join(', ')}`);
      }
    }
  }

  // Add cardinality constraints
  if (field.cardinality === 1) {
    lines.push(`${indent}  sh:maxCount 1 ;`);
  }

  if (field.required) {
    lines.push(`${indent}  sh:minCount 1 ;`);
  }

  if (typeof field.order === 'number') {
    lines.push(`${indent}  sh:order ${field.order} ;`);
  }

  // Remove trailing semicolon from last line
  const lastLine = lines[lines.length - 1];
  lines[lines.length - 1] = lastLine.replace(/ ;$/, '');

  lines.push(`${indent}]`);

  return lines.join('\n');
}

/**
 * Generate SHACL NodeShape for a content type
 */
function generateNodeShape(contentType) {
  const lines = [];
  const shapeName = contentType.contentTypeId.split('_')
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
  const targetClass = contentTypeClass(contentType.contentTypeId, contentType.contentTypeName);

  // Add prefixes at the top
  lines.push(...PREFIX_LINES);
  lines.push('');

  // Shapes are not ontology terms: keep them out of the hisrepo: namespace.
  // (The app mints its own profile IRIs when importing.)
  lines.push(`shape:${shapeName}Shape`);
  lines.push('  a sh:NodeShape ;');
  lines.push(`  sh:targetClass ${targetClass} ;`);
  lines.push(`  rdfs:label "${escapeTurtleString(contentType.contentTypeName)}" ;`);

  if (contentType.description) {
    lines.push(`  rdfs:comment "${escapeTurtleString(contentType.description)}" ;`);
  }

  // Add property shapes
  if (contentType.fields.length > 0) {
    lines.push('  sh:property');

    contentType.fields.forEach((field, index) => {
      const propertyShape = generatePropertyShape({ ...field, order: index }, '    ');
      lines.push(propertyShape);

      // Add comma between properties, period at the end
      if (index < contentType.fields.length - 1) {
        lines[lines.length - 1] += ' ,';
      } else {
        lines[lines.length - 1] += ' .';
      }
    });
  } else {
    // No fields, close with period
    lines[lines.length - 1] = lines[lines.length - 1].replace(/ ;$/, ' .');
  }

  return lines.join('\n');
}

/**
 * Main function
 */
async function main() {
  const args = process.argv.slice(2);
  const contentTypeName = args[0];

  console.error('🔧 Generating SHACL shapes from field definitions...');

  try {
    const outputDir = path.join(process.cwd(), 'scripts', 'output', 'shacl');
    const allFile = path.join(process.cwd(), 'scripts', 'output', 'all-content-types-fields.json');
    if (fs.existsSync(allFile)) {
      for (const ct of JSON.parse(fs.readFileSync(allFile, 'utf-8')).contentTypes) {
        bundleClasses[ct.contentTypeId] = contentTypeClass(ct.contentTypeId, ct.contentTypeName);
      }
    }
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }

    if (contentTypeName) {
      // Generate for specific content type
      const inputFile = path.join(process.cwd(), 'scripts', 'output', `${contentTypeName}-fields.json`);

      if (!fs.existsSync(inputFile)) {
        console.error(`❌ Input file not found: ${inputFile}`);
        console.error('Please run: npm run export-fields ' + contentTypeName);
        process.exit(1);
      }

      const data = JSON.parse(fs.readFileSync(inputFile, 'utf-8'));
      const shape = generateNodeShape(data.contentType);

      const outputFile = path.join(outputDir, `${contentTypeName}-shape.ttl`);
      fs.writeFileSync(outputFile, shape, 'utf-8');

      console.error(`✅ Generated SHACL shape for ${contentTypeName}`);
      console.error(`📄 Output file: ${outputFile}`);

    } else {
      // Generate for all content types
      const inputFile = path.join(process.cwd(), 'scripts', 'output', 'all-content-types-fields.json');

      if (!fs.existsSync(inputFile)) {
        console.error(`❌ Input file not found: ${inputFile}`);
        console.error('Please run: npm run export-fields');
        process.exit(1);
      }

      const data = JSON.parse(fs.readFileSync(inputFile, 'utf-8'));

      // Generate individual shape files
      data.contentTypes.forEach(contentType => {
        const shape = generateNodeShape(contentType);
        const outputFile = path.join(outputDir, `${contentType.contentTypeId}-shape.ttl`);
        fs.writeFileSync(outputFile, shape, 'utf-8');
        console.error(`  ✅ Generated ${contentType.contentTypeId}`);
      });

      // Generate combined file
      const combinedLines = [];
      combinedLines.push('# SHACL Shapes for HisRepo Content Types');
      combinedLines.push('# Generated: ' + new Date().toISOString());
      combinedLines.push('');
      combinedLines.push(...PREFIX_LINES);
      combinedLines.push('');

      data.contentTypes.forEach((contentType, index) => {
        combinedLines.push('# ' + '='.repeat(60));
        combinedLines.push(`# ${contentType.contentTypeName} (${contentType.contentTypeId})`);
        combinedLines.push('# ' + '='.repeat(60));
        combinedLines.push('');

        // Generate shape without prefixes (already added at top)
        const shape = generateNodeShape(contentType);
        const shapeWithoutPrefixes = shape.split('\n')
          .filter(line => !line.startsWith('@prefix'))
          .join('\n')
          .trim();

        combinedLines.push(shapeWithoutPrefixes);
        combinedLines.push('');
      });

      const combinedFile = path.join(outputDir, 'all-shapes.ttl');
      fs.writeFileSync(combinedFile, combinedLines.join('\n'), 'utf-8');

      console.error(`\n✅ Generated SHACL shapes for ${data.contentTypes.length} content types`);
      console.error(`📄 Combined output: ${combinedFile}`);
      console.error(`📁 Individual files: ${outputDir}`);
    }

  } catch (error) {
    console.error('❌ Error generating SHACL shapes:', error.message);
    if (error.stack) {
      console.error(error.stack);
    }
    process.exit(1);
  }
}

// Run the script
main().then(() => {
  if (unknownTerms.size) {
    console.error(`\n⚠️  Terms not found in HisRePO.ttl / PROV / schema.org lists (check spelling): ${[...unknownTerms].sort().join(', ')}`);
  }
});
