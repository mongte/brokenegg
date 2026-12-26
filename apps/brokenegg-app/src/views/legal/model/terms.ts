import { siteConfig } from '@/shared/config/site';
import type { LegalDocuments } from './types';

const { email, phone } = siteConfig.contact;

/** 이용약관. 납품·저작권·호스팅·환불은 결제 직전 고지(`pay.terms`)를 그대로 불러온다. */
export const termsDocument: LegalDocuments = {
  ko: {
    title: '이용약관',
    intro:
      '이 약관은 주식회사 브로큰에그(이하 "회사")가 홈페이지(www.brokenegg.co.kr)와 3D 콘텐츠 제작 서비스를 제공하는 조건, 그리고 회사와 고객의 권리와 의무를 정합니다.',
    sections: [
      {
        title: '제1조 (용어)',
        blocks: [
          {
            list: [
              '"서비스"는 회사가 제공하는 3D 콘텐츠 주문 제작, 3D 뷰어 제공과 이에 딸린 서비스를 말합니다.',
              '"고객"은 회사와 제작 범위와 금액을 합의하고 서비스를 이용하는 기업, 단체 또는 개인을 말합니다.',
              '"결제 링크"는 합의한 내용에 따라 회사가 고객에게 발급하는 온라인 결제 주소를 말합니다.',
              '"개별 계약"은 회사와 고객이 주고받은 계약서, 견적서 등 제작 조건을 정한 문서를 말합니다.',
            ],
          },
        ],
      },
      {
        title: '제2조 (약관의 게시와 변경)',
        blocks: [
          '회사는 이 약관을 홈페이지에서 볼 수 있게 게시합니다. 약관을 바꿀 때는 시행일과 변경 내용을 시행 7일 전부터 알리고, 고객에게 불리한 변경은 30일 전부터 알립니다.',
          '이미 맺은 계약에는 고객이 결제할 때 동의한 내용이 적용됩니다. 개별 계약이 이 약관과 다르면 개별 계약이 우선합니다.',
        ],
      },
      {
        title: '제3조 (계약의 성립)',
        blocks: [
          '서비스는 주문 제작 방식입니다. 고객의 문의를 받아 제작 범위, 일정, 금액을 협의하며, 회사와 고객이 이를 합의한 때에 계약이 성립합니다.',
          '상담 신청이나 문의를 보내는 것만으로는 계약이 성립하지 않습니다.',
        ],
      },
      {
        title: '제4조 (결제)',
        blocks: [
          '고객은 회사가 발급한 결제 링크에서 신용카드로 결제하거나, 회사와 따로 정한 방법으로 대금을 냅니다. 결제 링크에는 결제 항목, 납품 범위, 금액, 결제 기한이 표시됩니다.',
          '고객은 결제 전에 내용이 합의한 것과 같은지 확인해야 합니다. 다르면 결제하지 말고 회사에 알려 주세요. 기한이 지난 결제 링크는 쓸 수 없으며 새로 발급받아야 합니다.',
        ],
      },
      {
        title: '제5조 (납품)',
        blocks: ['납품 일정은 개별 계약에서 정합니다.', { payTerm: 'delivery' }],
      },
      { title: '제6조 (취소와 환불)', blocks: [
        { payTerm: 'refund' },
        `취소나 환불은 결제 요청 번호와 함께 이메일(${email})로 요청해 주세요.`,
        '이 조항은 「전자상거래 등에서의 소비자보호에 관한 법률」 등 관련 법령이 소비자에게 보장하는 권리를 제한하지 않습니다.',
      ] },
      { title: '제7조 (저작권과 이용 범위)', blocks: [
        { payTerm: 'copyright' },
        '홈페이지에 있는 글, 이미지, 영상, 3D 콘텐츠의 권리는 회사 또는 정당한 권리자에게 있으며, 허락 없이 복제하거나 배포할 수 없습니다.',
      ] },
      { title: '제8조 (3D 뷰어 호스팅)', blocks: [
        { payTerm: 'hosting' },
        '점검, 장애, 외부 서비스 중단 등으로 뷰어 제공이 일시적으로 멈출 수 있습니다. 미리 알 수 있는 중단은 사전에 안내합니다.',
      ] },
      {
        title: '제9조 (고객의 의무)',
        blocks: [
          {
            list: [
              '제작에 필요한 자료(도면, 사진, 제품 정보 등)를 약속한 때에 제공합니다.',
              '제공하는 자료를 사용할 권리가 있어야 하며, 다른 사람의 권리를 침해하지 않아야 합니다.',
              '결제와 문의 때 정확한 정보를 입력합니다.',
              '홈페이지나 뷰어의 정상적인 운영을 방해하지 않습니다.',
            ],
          },
          '고객의 자료 제공이 늦어지면 납품 일정이 그만큼 조정될 수 있습니다.',
        ],
      },
      {
        title: '제10조 (책임)',
        blocks: [
          '회사는 고의 또는 과실로 고객에게 손해를 입힌 경우 관련 법령에 따라 책임을 집니다.',
          '천재지변 등 불가항력이나 고객의 책임 있는 사유로 생긴 손해에는 책임을 지지 않습니다. 다만 회사에 고의나 과실이 있으면 그렇지 않습니다.',
        ],
      },
      {
        title: '제11조 (개인정보)',
        blocks: ['회사는 고객의 개인정보를 홈페이지에 게시한 개인정보처리방침에 따라 처리합니다.'],
      },
      {
        title: '제12조 (준거법과 분쟁 해결)',
        blocks: [
          '이 약관에는 대한민국 법을 적용합니다. 분쟁이 생기면 먼저 협의로 해결하며, 해결되지 않으면 「민사소송법」에 따른 관할 법원에서 해결합니다.',
        ],
      },
      {
        title: '제13조 (문의)',
        blocks: [{ list: [`이메일: ${email}`, `전화: ${phone}`] }],
      },
    ],
  },
  en: {
    title: 'Terms of Service',
    intro:
      'These terms set out the conditions on which Broken Egg Inc. (the "Company") provides its website (www.brokenegg.co.kr) and 3D content production services, and the rights and duties of the Company and its clients. If the Korean and English versions differ, the Korean version prevails.',
    sections: [
      {
        title: '1. Definitions',
        blocks: [
          {
            list: [
              '"Service" means custom 3D content production, 3D viewer hosting and related services provided by the Company.',
              '"Client" means a company, organization or individual that agrees on scope and price with the Company and uses the Service.',
              '"Payment link" means the online payment address the Company issues to a Client for the agreed work.',
              '"Individual contract" means a contract, quotation or other document that sets the production terms.',
            ],
          },
        ],
      },
      {
        title: '2. Posting and changes',
        blocks: [
          'We post these terms on the website. We announce changes and their effective date at least 7 days in advance, or 30 days in advance if the change is unfavorable to Clients.',
          'Contracts already made are governed by what the Client agreed to at the time of payment. If an individual contract differs from these terms, the individual contract prevails.',
        ],
      },
      {
        title: '3. Formation of contract',
        blocks: [
          'The Service is made to order. We discuss scope, schedule and price after your inquiry, and the contract is formed when both parties agree on them.',
          'Sending a consultation request or an inquiry does not by itself form a contract.',
        ],
      },
      {
        title: '4. Payment',
        blocks: [
          'Clients pay by card through the payment link we issue, or by another method agreed with us. The payment link shows the item, scope of delivery, amount and due date.',
          'Please check before paying that the details match what was agreed. If they do not, do not pay and let us know. An expired payment link cannot be used and must be reissued.',
        ],
      },
      {
        title: '5. Delivery',
        blocks: ['The delivery schedule is set in the individual contract.', { payTerm: 'delivery' }],
      },
      { title: '6. Cancellation and refunds', blocks: [
        { payTerm: 'refund' },
        `To request a cancellation or refund, email ${email} with your payment request number.`,
        'Nothing in this section limits the rights that consumers have under the Act on the Consumer Protection in Electronic Commerce of Korea or other applicable laws.',
      ] },
      { title: '7. Copyright and scope of use', blocks: [
        { payTerm: 'copyright' },
        'Text, images, videos and 3D content on this website belong to the Company or their rightful owners and may not be copied or distributed without permission.',
      ] },
      { title: '8. 3D viewer hosting', blocks: [
        { payTerm: 'hosting' },
        'The viewer may be temporarily unavailable due to maintenance, failures or interruptions of external services. We give advance notice of interruptions we can foresee.',
      ] },
      {
        title: "9. Client's duties",
        blocks: [
          {
            list: [
              'Provide the materials needed for production (drawings, photos, product information and so on) on time.',
              "Have the right to use the materials provided, without infringing others' rights.",
              'Enter accurate information for payments and inquiries.',
              'Do not interfere with the normal operation of the website or viewer.',
            ],
          },
          'If materials are provided late, the delivery schedule may be adjusted accordingly.',
        ],
      },
      {
        title: '10. Liability',
        blocks: [
          'The Company is liable under applicable law for damage it causes to a Client intentionally or negligently.',
          'The Company is not liable for damage caused by force majeure or by reasons attributable to the Client, unless the Company acted intentionally or negligently.',
        ],
      },
      {
        title: '11. Personal information',
        blocks: ['We handle personal information in accordance with the Privacy Policy posted on this website.'],
      },
      {
        title: '12. Governing law and disputes',
        blocks: [
          'These terms are governed by the laws of the Republic of Korea. The parties first try to resolve disputes by discussion. Otherwise, disputes are resolved by the competent court under the Civil Procedure Act of Korea.',
        ],
      },
      {
        title: '13. Contact',
        blocks: [{ list: [`Email: ${email}`, `Phone: ${phone}`] }],
      },
    ],
  },
};
