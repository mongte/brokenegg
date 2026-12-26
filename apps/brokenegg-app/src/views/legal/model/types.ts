/** 결제 직전 고지(messages 의 `pay.terms.<key>`) 중 약관에서 그대로 불러 쓰는 항목. */
export type PayTermKey = 'delivery' | 'copyright' | 'hosting' | 'refund';

export type LegalBlock =
  | string
  | { list: string[] }
  | { table: { head: string[]; rows: string[][] } }
  /** 결제 페이지와 문구가 어긋나지 않도록 본문을 복사하지 않고 참조한다. */
  | { payTerm: PayTermKey };

export interface LegalSection {
  title: string;
  blocks: LegalBlock[];
}

export interface LegalDocument {
  title: string;
  intro: string;
  sections: LegalSection[];
}

export type LegalDocuments = Record<'ko' | 'en', LegalDocument>;
