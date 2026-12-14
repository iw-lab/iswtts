import { readAsStringAsync, EncodingType } from 'expo-file-system/legacy';
import JSZip from 'jszip';

// Word(.docx = zip) 온디바이스 텍스트 추출. 본문은 word/document.xml 의 <w:p>(문단) 안 <w:t>(글자).
// 이전엔 .docx 가 'txt' 로 빠져 zip 바이트를 글자로 읽어 깨진 글이 나왔다(v1.35.0 에서 고침).
export async function extractDocx(uri: string): Promise<string> {
  const b64 = await readAsStringAsync(uri, { encoding: EncodingType.Base64 });
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(b64, { base64: true });
  } catch {
    throw new Error(LEGACY_DOC_MSG);
  }
  const path = (await mainDocumentPath(zip)) || 'word/document.xml';
  const f = zip.file(path);
  if (!f) throw new Error('Word 문서 본문(document.xml)을 찾지 못했습니다');
  const text = docxXmlToText(await f.async('string'));
  if (!text) throw new Error('Word 문서에서 읽을 글자를 찾지 못했습니다');
  return text;
}

export const LEGACY_DOC_MSG =
  '옛 Word 형식(.doc)은 읽을 수 없습니다. Word·한글에서 「다른 이름으로 저장 → .docx」로 바꿔 다시 불러오세요.';

// _rels/.rels 의 officeDocument 대상(보통 word/document.xml, 드물게 다른 이름).
async function mainDocumentPath(zip: JSZip): Promise<string | null> {
  const rels = zip.file('_rels/.rels');
  if (!rels) return null;
  const xml = await rels.async('string');
  for (const m of xml.matchAll(/<Relationship\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/Type="[^"]*\/officeDocument"/i.test(tag)) continue;
    const target = /Target="([^"]+)"/i.exec(tag)?.[1];
    if (target) return target.replace(/^\//, '');
  }
  return null;
}

// document.xml → 낭독용 글. 한 번 훑는 선형 토크나이저(손상 파일 정규식 폭주 방지 — lib/html.ts 와 같은 이유).
// <w:t> 안 글자만 모은다 → 지운 글(<w:delText>)·필드 코드(<w:instrText>)는 자연히 빠진다.
export function docxXmlToText(xml: string): string {
  const out: string[] = [];
  let inT = false;
  // 정규식 대신 indexOf 로 훑는다 — `>` 없는 손상 파일에서 정규식은 O(n²)(20만 태그 885초 실측).
  let i = 0;
  while (i < xml.length) {
    const lt = xml.indexOf('<', i);
    const textEnd = lt < 0 ? xml.length : lt;
    if (textEnd > i && inT) out.push(decodeEntities(xml.slice(i, textEnd)));
    if (lt < 0) break;
    const gt = xml.indexOf('>', lt + 1);
    if (gt < 0) break; // 닫히지 않은 태그 = 파일 끝이 잘림
    const tag = xml.slice(lt + 1, gt);
    i = gt + 1;
    const close = tag[0] === '/';
    const selfClose = tag[tag.length - 1] === '/';
    const name = /^\/?(w:[A-Za-z]+)/.exec(tag)?.[1];
    if (!name) continue;
    if (name === 'w:t') {
      inT = !close && !selfClose;
    } else if (name === 'w:tab' && !close) {
      out.push(' ');
    } else if ((name === 'w:br' || name === 'w:cr') && !close) {
      out.push('\n');
    } else if (name === 'w:p' && (close || selfClose)) {
      out.push('\n');
    } else if (name === 'w:tc' && close) {
      out.push(' ');
    }
  }
  return out
    .join('')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (all, e: string) => {
    const k = e.toLowerCase();
    if (k === 'amp') return '&';
    if (k === 'lt') return '<';
    if (k === 'gt') return '>';
    if (k === 'quot') return '"';
    if (k === 'apos') return "'";
    const cp = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
    try {
      return String.fromCodePoint(cp);
    } catch {
      return all;
    }
  });
}
