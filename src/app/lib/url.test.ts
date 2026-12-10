import { describe, expect, it } from 'vitest';
import { downloadedPdfViewer, fileUrl, hostOf, internalPage, isPdfUrl, pdfSource, pdfViewerUrl, resolveInput, splitForDisplay } from './url';
import { normalizeCombo, prettyCombo } from './keys';
import { parseBookmarksHtml } from './bookmarks';

describe('resolveInput', () => {
  it('keeps full URLs and internal pages', () => {
    expect(resolveInput('https://a.fr/x', 'google')).toBe('https://a.fr/x');
    expect(resolveInput('explore://history', 'google')).toBe('explore://history');
  });
  it('adds https to bare domains and http to local hosts', () => {
    expect(resolveInput('wikipedia.org', 'google')).toBe('https://wikipedia.org');
    expect(resolveInput('localhost:3000/a', 'google')).toBe('http://localhost:3000/a');
    expect(resolveInput('192.168.1.1', 'google')).toBe('http://192.168.1.1');
  });
  it('searches anything else with the chosen engine', () => {
    expect(resolveInput('météo paris', 'duckduckgo')).toBe('https://duckduckgo.com/?q=m%C3%A9t%C3%A9o%20paris');
    expect(resolveInput('rust.lang tutorial', 'google')).toContain('google.com/search?q=rust.lang%20tutorial');
    expect(resolveInput('c++', 'explore')).toBe('explore://search?q=c%2B%2B');
  });
  it('opens a new tab page for empty input', () => {
    expect(resolveInput('   ', 'google')).toBe('explore://newtab');
  });
});

describe('url helpers', () => {
  it('parses internal pages', () => {
    expect(internalPage('explore://search?q=a')?.page).toBe('search');
    expect(internalPage('explore://search?q=a')?.params.get('q')).toBe('a');
    expect(internalPage('explore://nope')).toBeNull();
    expect(internalPage('https://x.org')).toBeNull();
  });
  it('splits urls for display', () => {
    expect(splitForDisplay('https://www.example.com/a?b=1')).toEqual({ host: 'example.com', rest: '/a?b=1', secure: true });
    expect(splitForDisplay('http://example.com/').secure).toBe(false);
    expect(hostOf('not a url')).toBe('');
  });
});

describe('shortcuts', () => {
  it('normalizes ctrl and cmd to mod', () => {
    expect(normalizeCombo('Ctrl+Shift+T')).toBe('mod+shift+t');
    expect(normalizeCombo('meta+shift+t')).toBe('mod+shift+t');
    expect(normalizeCombo('shift+ctrl+tab')).toBe('mod+shift+tab');
  });
  it('prints readable combos', () => {
    expect(prettyCombo('mod+shift+t', 'fr')).toBe('Ctrl+Maj+T');
  });
});

describe('imports', () => {
  it('reads Netscape bookmark exports with folders', () => {
    const html = `<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p>
      <DT><H3>Dev</H3><DL><p><DT><A HREF="https://github.com">GitHub</A></DL><p>
      <DT><A HREF="https://wikipedia.org">Wiki</A>
      <DT><A HREF="javascript:alert(1)">Bad</A>
    </DL>`;
    const items = parseBookmarksHtml(html);
    const folder = items.find((b) => b.folder)!;
    expect(folder.title).toBe('Dev');
    expect(items.find((b) => b.title === 'GitHub')?.parentId).toBe(folder.id);
    expect(items.find((b) => b.title === 'Wiki')?.parentId).toBeNull();
    expect(items.some((b) => b.title === 'Bad')).toBe(false);
  });
});

describe('lecteur PDF', () => {
  it('reconnaît les liens directs vers un PDF', () => {
    expect(isPdfUrl('https://x.org/docs/Rapport.PDF?v=2')).toBe(true);
    expect(isPdfUrl('file:///home/a/b.pdf')).toBe(true);
    expect(isPdfUrl('https://x.org/a.pdf#explore-raw')).toBe(false);
    expect(isPdfUrl('https://x.org/pdf/view')).toBe(false);
    expect(isPdfUrl('explore://pdf?src=x')).toBe(false);
  });

  it('aller-retour entre le fichier et la page du lecteur', () => {
    const src = 'https://x.org/a b.pdf?x=1&y=2';
    const page = pdfViewerUrl(src);
    expect(internalPage(page)?.page).toBe('pdf');
    expect(pdfSource(page)).toBe(src);
    expect(splitForDisplay(page).host).toBe('x.org');
  });

  it('chemins du disque en file://', () => {
    expect(fileUrl('/home/me/Mon rapport.pdf')).toBe('file:///home/me/Mon%20rapport.pdf');
    expect(fileUrl('C:\\Users\\me\\a#1.pdf')).toBe('file:///C:/Users/me/a%231.pdf');
    expect(downloadedPdfViewer('/tmp/a.pdf', 'a.pdf')).toBe(pdfViewerUrl('file:///tmp/a.pdf'));
    expect(downloadedPdfViewer('content://x/1', 'a.pdf')).toBeNull();
    expect(downloadedPdfViewer('/tmp/a.zip', 'a.zip')).toBeNull();
  });
});
