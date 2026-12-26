import { useLocale, useTranslations } from 'next-intl';
import { SiteHeader } from '@/widgets/site-header';
import { SiteFooter } from '@/widgets/site-footer';
import { LEGAL_EFFECTIVE_DATE } from '@/shared/config/legal';
import type { LegalBlock, LegalDocuments } from '../model/types';
import styles from './legal-page.module.css';

/** 개인정보처리방침·이용약관 공용 화면. 본문은 모든 페이지로 내려가지 않도록 messages 대신 model 에 둔다. */
export function LegalPage({ tag, documents }: { tag: string; documents: LegalDocuments }) {
  const locale = useLocale();
  const t = useTranslations('legal');
  const doc = documents[locale === 'en' ? 'en' : 'ko'];

  return (
    <>
      <div className="grid-bg" />
      <div className="canvas">
        <SiteHeader />
        <main>
          <section className={styles.head}>
            <span className="section-tag">{tag}</span>
            <h1 className={styles.title}>{doc.title}</h1>
            <p className={styles.date}>
              {LEGAL_EFFECTIVE_DATE ? t('effective', { date: LEGAL_EFFECTIVE_DATE }) : t('draft')}
            </p>
            <p className={styles.intro}>{doc.intro}</p>
          </section>
          <div className={styles.body}>
            {doc.sections.map((section) => (
              <section key={section.title} className={styles.section}>
                <h2>{section.title}</h2>
                <div className={styles.blocks}>
                  {section.blocks.map((block, i) => (
                    <Block key={i} block={block} label={section.title} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        </main>
        <SiteFooter />
      </div>
    </>
  );
}

function Block({ block, label }: { block: LegalBlock; label: string }) {
  const t = useTranslations('pay.terms');
  if (typeof block === 'string') return <p>{block}</p>;
  if ('payTerm' in block) return <p className={styles.preLine}>{t(`${block.payTerm}.body`)}</p>;
  if ('list' in block) {
    return (
      <ul>
        {block.list.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    );
  }
  return (
    // 좁은 화면에서 표만 가로로 스크롤한다. 키보드로도 움직일 수 있게 포커스를 받는다.
    <div className={styles.tableWrap} role="region" aria-label={label} tabIndex={0}>
      <table>
        <thead>
          <tr>
            {block.table.head.map((cell) => (
              <th key={cell} scope="col">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.table.rows.map((row) => (
            <tr key={row[0]}>
              {row.map((cell, i) => (i === 0 ? <th key={i} scope="row">{cell}</th> : <td key={i}>{cell}</td>))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
