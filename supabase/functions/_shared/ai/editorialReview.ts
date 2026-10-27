/** Optional deterministic review. Never rewrites text or claims semantic/citation verification. */
export interface EditorialIssue {
  original: string;
  issue: string;
  proposedRevision: string;
  explanation: string;
}

export interface ProtectedEvidence {
  /** Exact source-validated spans: facts, equations, units, citations, quotations. */
  spans: readonly string[];
}

export function reviewRevision(original: string, revised: string, evidence: ProtectedEvidence) {
  const issues: EditorialIssue[] = [];
  for (const span of new Set(evidence.spans)) {
    if (!span || !original.includes(span)) {
      issues.push({ original: span, issue: 'Protection span absent from original', proposedRevision: '', explanation: 'Check the source evidence manifest before reviewing this revision.' });
      continue;
    }
    const count = (text: string) => text.split(span).length - 1;
    if (count(revised) < count(original)) {
      issues.push({ original: span, issue: 'Protected evidence removed or changed', proposedRevision: span, explanation: 'Restore the validated span or document an evidence-supported correction; this review cannot approve the change.' });
    }
  }
  const originalCitations = original.match(/\[\d+(?:\s*[-–,]\s*\d+)*\]/g) ?? [];
  for (const citation of new Set(originalCitations)) {
    if (!revised.includes(citation)) {
      issues.push({ original: citation, issue: 'Numbered citation removed or changed', proposedRevision: citation, explanation: 'Restore the citation and check its association with the claim against the source.' });
    }
  }
  const fillers = ['It is important to note that', 'In conclusion, it is evident that', 'This highlights the critical importance of', 'This has far-reaching implications'];
  for (const phrase of fillers) {
    for (const match of revised.matchAll(new RegExp(phrase, 'gi'))) {
      issues.push({ original: match[0], issue: 'Potential formulaic or unsupported wording', proposedRevision: '', explanation: 'Consider removing the lead-in and stating the specific supported finding directly. This is an editorial signal, not evidence of authorship.' });
    }
  }
  return {
    issues,
    evidencePreserved: !issues.some(item => item.issue !== 'Potential formulaic or unsupported wording'),
    requiresHumanMeaningReview: original !== revised,
    citationSupportVerified: false as const,
  };
}