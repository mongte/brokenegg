import { siteConfig } from '@/shared/config/site';
import type { LegalDocuments } from './types';

const { email, phone } = siteConfig.contact;

/**
 * 개인정보처리방침. 코드가 실제로 하는 일만 적는다. 아래가 바뀌면 이 문서도 고친다.
 * - 상담 신청: app/api/demo-request (Resend 메일로만 전달, DB 저장 없음)
 * - 결제: supabase payments·payment_requests, 포트원·PG
 * - 저장 지역: Supabase 시드니, Vercel 서버 함수 시드니(vercel.json regions)
 */
export const privacyDocument: LegalDocuments = {
  ko: {
    title: '개인정보처리방침',
    intro:
      '주식회사 브로큰에그(이하 "회사")는 「개인정보 보호법」 등 관련 법령을 지키며, 홈페이지(www.brokenegg.co.kr)에서 처리하는 개인정보의 내용과 보호 방법을 아래와 같이 안내합니다.',
    sections: [
      {
        title: '1. 처리 목적, 항목, 보유 기간',
        blocks: [
          '회사는 회원가입을 받지 않으며, 아래 경우에만 필요한 정보를 처리합니다.',
          {
            table: {
              head: ['구분', '항목', '목적', '보유 기간'],
              rows: [
                ['상담 신청', '회사명, 이름, 연락처, 이메일, 문의 내용', '요청 접수 확인과 회신', '문의 응대 완료 후 1년'],
                ['결제', '결제자 이름, 이메일, 결제 금액·일시·수단·상태, 고지 동의 시각', '결제 확인, 영수증·납품 안내, 결제·환불 문의 응대', '5년 (전자상거래법)'],
                ['결제 요청 발급', '고객사명, 담당자 이름, 이메일', '합의한 내용의 결제 링크 발급과 계약 이행', '5년 (전자상거래법)'],
              ],
            },
          },
          '카드 번호 등 결제 수단 정보는 결제대행사의 결제창에서 입력하며, 회사는 카드 번호를 저장하지 않습니다.',
          '홈페이지에 접속하면 IP 주소, 접속 일시, 브라우저 종류 같은 기록이 호스팅 과정에서 자동으로 생성될 수 있습니다. 이 기록은 서비스 제공과 보안을 위해서만 쓰입니다.',
        ],
      },
      {
        title: '2. 법령에 따른 보관',
        blocks: [
          '「전자상거래 등에서의 소비자보호에 관한 법률」에 따라 아래 기록은 정해진 기간 동안 보관합니다.',
          {
            list: [
              '계약 또는 청약철회 등에 관한 기록: 5년',
              '대금 결제 및 재화 등의 공급에 관한 기록: 5년',
              '소비자의 불만 또는 분쟁 처리에 관한 기록: 3년',
            ],
          },
        ],
      },
      {
        title: '3. 파기 절차와 방법',
        blocks: [
          '보유 기간이 지나거나 처리 목적을 달성한 개인정보는 지체 없이 파기합니다. 전자 파일은 복구할 수 없는 방법으로 삭제하고, 종이 문서는 분쇄하거나 소각합니다. 법령에 따라 보관해야 하는 정보는 다른 목적으로 이용하지 않습니다.',
        ],
      },
      {
        title: '4. 제3자 제공',
        blocks: [
          '회사는 개인정보를 제1항의 목적 안에서만 처리합니다. 정보주체가 동의한 경우나 법률에 특별한 규정이 있는 경우 등 「개인정보 보호법」이 허용하는 경우에만 제3자에게 제공합니다.',
        ],
      },
      {
        title: '5. 처리 위탁',
        blocks: [
          '회사는 서비스 운영을 위해 아래와 같이 업무를 맡기고 있습니다.',
          {
            table: {
              head: ['수탁자', '맡긴 업무'],
              rows: [
                ['포트원', '결제 연동과 결제 내역 확인'],
                ['한국정보통신(KICC)', '신용카드 결제 처리'],
                ['Vercel Inc.', '홈페이지 운영과 서버 실행'],
                ['Supabase, Inc.', '결제 기록 데이터베이스 보관'],
                ['Resend (Plus Five Five, Inc.)', '상담 신청 메일 전달, 결제·환불 안내 메일 발송'],
                ['Cloudflare, Inc.', '3D 뷰어 파일 전송'],
              ],
            },
          },
        ],
      },
      {
        title: '6. 국외 이전',
        blocks: [
          '계약 이행과 서비스 제공에 필요한 처리 위탁·보관을 위해 「개인정보 보호법」 제28조의8에 따라 아래와 같이 개인정보가 국외로 이전됩니다. 모두 홈페이지를 이용하는 시점에 암호화된 네트워크로 전송됩니다.',
          {
            table: {
              head: ['이전받는 자 (연락처)', '국가', '이전 항목', '목적', '보유 기간'],
              rows: [
                ['Vercel Inc. (privacy@vercel.com)', '호주(시드니), 미국', '상담 신청·결제 때 입력한 정보, 접속 기록', '홈페이지 운영과 서버 실행', '처리 완료 또는 위탁 종료 시까지'],
                ['Supabase, Inc. (privacy@supabase.com)', '호주(시드니)', '결제자 이름·이메일, 결제 기록, 고객사 담당자 정보', '데이터베이스 보관', '제1항의 보유 기간'],
                ['Resend (support@resend.com)', '미국', '상담 신청 때 입력한 정보, 결제자 이름·이메일과 결제 내역', '메일 발송', '처리 완료 또는 위탁 종료 시까지'],
                ['Cloudflare, Inc. (dpo@cloudflare.com)', '미국 등', '접속 IP 주소', '3D 뷰어 파일 전송', '처리 완료 또는 위탁 종료 시까지'],
              ],
            },
          },
          `국외 이전을 원하지 않으면 온라인 양식을 쓰지 않고 전화(${phone})로 문의할 수 있습니다. 이미 입력한 정보는 같은 연락처로 처리 정지나 삭제를 요청할 수 있습니다. 이전을 거부하면 온라인 상담 신청과 온라인 결제는 이용할 수 없습니다.`,
        ],
      },
      {
        title: '7. 쿠키와 외부 자원',
        blocks: [
          '회사는 광고나 방문 분석을 위한 쿠키를 쓰지 않습니다. 언어 설정과 관리자 로그인 유지에 필요한 쿠키만 씁니다. 브라우저 설정에서 쿠키를 거부하거나 삭제할 수 있으며, 이 경우 언어 설정이 유지되지 않을 수 있습니다.',
          '글꼴을 불러오기 위해 Google Fonts와 jsDelivr에 접속하며, 이때 IP 주소가 해당 업체에 전달될 수 있습니다.',
        ],
      },
      {
        title: '8. 정보주체의 권리와 행사 방법',
        blocks: [
          `정보주체는 언제든지 개인정보의 열람, 정정, 삭제, 처리 정지와 동의 철회를 요청할 수 있습니다. 이메일(${email})이나 전화(${phone})로 요청하시면 본인 확인 후 지체 없이 처리합니다. 대리인을 통해서도 요청할 수 있으며, 이때 위임장이 필요합니다.`,
          '법령에 따라 보관해야 하는 정보는 삭제 요청이 제한될 수 있습니다.',
        ],
      },
      {
        title: '9. 안전성 확보 조치',
        blocks: [
          {
            list: [
              '모든 페이지와 양식에 암호화 통신(HTTPS) 적용',
              '결제 기록과 관리자 화면은 권한이 있는 관리자만 접근',
              '카드 번호는 저장하지 않고 결제대행사 결제창에서만 처리',
            ],
          },
        ],
      },
      {
        title: '10. 개인정보 보호책임자',
        blocks: [{ list: ['성명: 이상문 (대표자)', `이메일: ${email}`, `전화: ${phone}`] }],
      },
      {
        title: '11. 권익침해 구제 방법',
        blocks: [
          '개인정보 침해에 대한 상담이나 분쟁 해결이 필요하면 아래 기관에 문의할 수 있습니다.',
          {
            list: [
              '개인정보분쟁조정위원회: 1833-6972 (www.kopico.go.kr)',
              '개인정보침해신고센터: 118 (privacy.kisa.or.kr)',
              '대검찰청: 1301 (www.spo.go.kr)',
              '경찰청: 182 (ecrm.police.go.kr)',
            ],
          },
        ],
      },
      {
        title: '12. 처리방침의 변경',
        blocks: ['이 처리방침을 바꿀 때는 시행 전에 홈페이지에 변경 내용과 시행일을 알립니다.'],
      },
    ],
  },
  en: {
    title: 'Privacy Policy',
    intro:
      'Broken Egg Inc. (the "Company") complies with the Personal Information Protection Act of Korea and other applicable laws. This policy explains how we handle personal information on www.brokenegg.co.kr. If the Korean and English versions differ, the Korean version prevails.',
    sections: [
      {
        title: '1. Purposes, items and retention',
        blocks: [
          'We do not offer user accounts. We process personal information only in the cases below.',
          {
            table: {
              head: ['Case', 'Items', 'Purpose', 'Retention'],
              rows: [
                ['Consultation request', 'Company, name, phone number, email, message', 'Confirming and answering your request', '1 year after the inquiry is closed'],
                ['Payment', 'Payer name, email, payment amount, time, method and status, time of consent', 'Confirming payment, sending receipts and delivery notices, handling payment and refund inquiries', '5 years (E-Commerce Act of Korea)'],
                ['Payment link', 'Client company, contact name, email', 'Issuing the agreed payment link and performing the contract', '5 years (E-Commerce Act of Korea)'],
              ],
            },
          },
          "Card details are entered in the payment provider's window. We do not store card numbers.",
          'When you visit the site, records such as your IP address, access time and browser type may be generated automatically by our hosting providers. They are used only to provide and secure the service.',
        ],
      },
      {
        title: '2. Records kept by law',
        blocks: [
          'Under the Act on the Consumer Protection in Electronic Commerce of Korea, we keep the following records.',
          {
            list: [
              'Records on contracts and withdrawal of offers: 5 years',
              'Records on payment and supply of goods or services: 5 years',
              'Records on consumer complaints and disputes: 3 years',
            ],
          },
        ],
      },
      {
        title: '3. Destruction',
        blocks: [
          'We destroy personal information without delay once the retention period ends or the purpose is fulfilled. Electronic files are deleted so that they cannot be recovered, and paper documents are shredded or incinerated. Information kept by law is not used for any other purpose.',
        ],
      },
      {
        title: '4. Disclosure to third parties',
        blocks: [
          'We process personal information only within the purposes in Section 1. We provide it to third parties only where the Personal Information Protection Act allows, such as with your consent or where the law specifically requires it.',
        ],
      },
      {
        title: '5. Processors',
        blocks: [
          'We entrust the following work to operate the service.',
          {
            table: {
              head: ['Processor', 'Work entrusted'],
              rows: [
                ['PortOne', 'Payment integration and payment records'],
                ['Korea Information & Communications (KICC)', 'Card payment processing'],
                ['Vercel Inc.', 'Website hosting and server execution'],
                ['Supabase, Inc.', 'Database storage of payment records'],
                ['Resend (Plus Five Five, Inc.)', 'Delivery of consultation request emails and payment and refund notices'],
                ['Cloudflare, Inc.', 'Delivery of 3D viewer files'],
              ],
            },
          },
        ],
      },
      {
        title: '6. Overseas transfer',
        blocks: [
          'Under Article 28-8 of the Personal Information Protection Act, personal information is transferred outside Korea for processing and storage needed to perform the contract and provide the service. It is sent over an encrypted network when you use the site.',
          {
            table: {
              head: ['Recipient (contact)', 'Country', 'Items', 'Purpose', 'Retention'],
              rows: [
                ['Vercel Inc. (privacy@vercel.com)', 'Australia (Sydney), United States', 'Information entered in consultation requests and payments, access records', 'Website hosting and server execution', 'Until processing or the entrustment ends'],
                ['Supabase, Inc. (privacy@supabase.com)', 'Australia (Sydney)', 'Payer name and email, payment records, client contact details', 'Database storage', 'Retention period in Section 1'],
                ['Resend (support@resend.com)', 'United States', 'Information entered in consultation requests, payer name and email, payment details', 'Email delivery', 'Until processing or the entrustment ends'],
                ['Cloudflare, Inc. (dpo@cloudflare.com)', 'United States and others', 'IP address', 'Delivery of 3D viewer files', 'Until processing or the entrustment ends'],
              ],
            },
          },
          `If you do not want your information transferred overseas, contact us by phone (${phone}) instead of using the online forms. You can ask us to stop processing or delete information you already entered through the same contact. If you refuse the transfer, you cannot use online consultation requests or online payment.`,
        ],
      },
      {
        title: '7. Cookies and external resources',
        blocks: [
          'We do not use cookies for advertising or analytics. We use only the cookies needed for language settings and administrator sign-in. You can refuse or delete cookies in your browser, in which case your language setting may not be kept.',
          'The site loads fonts from Google Fonts and jsDelivr, so your IP address may be sent to those providers.',
        ],
      },
      {
        title: '8. Your rights',
        blocks: [
          `You may ask to access, correct, delete or stop the processing of your personal information, or withdraw consent, at any time by email (${email}) or phone (${phone}). We will act without delay after verifying your identity. An authorized representative may also make a request with a power of attorney.`,
          'Deletion may be limited for information we must keep by law.',
        ],
      },
      {
        title: '9. Security measures',
        blocks: [
          {
            list: [
              'Encrypted communication (HTTPS) on all pages and forms',
              'Payment records and admin pages are accessible only to authorized administrators',
              "Card numbers are not stored and are handled only in the payment provider's window",
            ],
          },
        ],
      },
      {
        title: '10. Privacy officer',
        blocks: [{ list: ['Name: Lee Sang-mun (CEO)', `Email: ${email}`, `Phone: ${phone}`] }],
      },
      {
        title: '11. Remedies',
        blocks: [
          'You can contact the following Korean authorities for advice or dispute resolution.',
          {
            list: [
              'Personal Information Dispute Mediation Committee: 1833-6972 (www.kopico.go.kr)',
              'Privacy Infringement Report Center: 118 (privacy.kisa.or.kr)',
              "Supreme Prosecutors' Office: 1301 (www.spo.go.kr)",
              'Korean National Police Agency: 182 (ecrm.police.go.kr)',
            ],
          },
        ],
      },
      {
        title: '12. Changes',
        blocks: ['We will post any changes and their effective date on this site before they take effect.'],
      },
    ],
  },
};
