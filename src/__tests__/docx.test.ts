import JSZip from 'jszip';
import { docxXmlToText } from '../extract/docx';
import { formatFromName } from '../extract';

jest.mock('expo-document-picker', () => ({}));
jest.mock('expo-file-system/legacy', () => ({
  EncodingType: { Base64: 'base64' },
  readAsStringAsync: jest.fn(),
}));

const W = (body: string) =>
  `<?xml version="1.0"?><w:document xmlns:w="x"><w:body>${body}</w:body></w:document>`;

describe('docx 추출', () => {
  it('확장자 → docx 형식(예전엔 txt 로 빠져 깨졌다)', () => {
    expect(formatFromName('노래 교재.DOCX')).toBe('docx');
    expect(formatFromName('a.txt')).toBe('txt');
  });

  it('문단·탭·줄바꿈·엔티티, 지운 글·필드 코드는 뺀다', () => {
    const xml = W(
      '<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>첫 </w:t></w:r><w:r><w:t xml:space="preserve">문단 &amp; &#xAC00;</w:t></w:r></w:p>' +
        '<w:p><w:r><w:t>둘</w:t><w:tab/><w:t>째</w:t><w:br/><w:t>줄</w:t></w:r>' +
        '<w:del><w:r><w:delText>지운글</w:delText></w:r></w:del>' +
        '<w:r><w:instrText>PAGE</w:instrText></w:r></w:p><w:p/>' +
        '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>칸1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>칸2</w:t></w:r></w:p></w:tc></w:tr></w:tbl>',
    );
    expect(docxXmlToText(xml)).toBe('첫 문단 & 가\n둘 째\n줄\n\n칸1\n칸2');
  });

  it('extractDocx: zip → 본문, .rels 의 다른 본문 경로도 따른다', async () => {
    const zip = new JSZip();
    zip.file('_rels/.rels', '<Relationships><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document2.xml"/></Relationships>');
    zip.file('word/document2.xml', W('<w:p><w:r><w:t>안녕하세요</w:t></w:r></w:p>'));
    const b64 = await zip.generateAsync({ type: 'base64' });
    const fs = require('expo-file-system/legacy');
    fs.readAsStringAsync.mockResolvedValueOnce(b64);
    const { extractDocx } = require('../extract/docx');
    await expect(extractDocx('file:///x.docx')).resolves.toBe('안녕하세요');
  });

  it('zip 이 아니면(옛 .doc) 고칠 길을 알려 준다', async () => {
    const fs = require('expo-file-system/legacy');
    fs.readAsStringAsync.mockResolvedValueOnce(Buffer.from('\xd0\xcf\x11\xe0 old doc').toString('base64'));
    const { extractDocx } = require('../extract/docx');
    await expect(extractDocx('file:///x.doc')).rejects.toThrow('.docx');
  });

  it('선형 시간: 닫히지 않은 태그 덩어리에도 멈추지 않는다', () => {
    const t = Date.now();
    docxXmlToText('<w:t>' + '<w:r'.repeat(200000));
    expect(Date.now() - t).toBeLessThan(2000);
  });
});
