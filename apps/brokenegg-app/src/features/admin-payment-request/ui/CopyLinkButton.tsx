'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import styles from './payment-request.module.css';

/** 결제 링크 복사. 클립보드가 막힌 환경이면 조용히 무시한다(링크는 화면에 보인다). */
export function CopyLinkButton({ url, label = '결제 링크 복사' }: { url: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard 미지원 */
    }
  }

  return (
    <button
      type="button"
      className={styles.copyBtn}
      onClick={copy}
      aria-label={copied ? '복사됨' : label}
      title={copied ? '복사됨' : label}
    >
      {copied ? <Check size={15} /> : <Copy size={15} />}
    </button>
  );
}
