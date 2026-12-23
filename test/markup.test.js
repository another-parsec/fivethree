import { describe, expect, it } from 'vitest';
import { create_feature, create_record, strip_markup } from '../src/core/model.js';
describe('strip_markup', () => {
  it('removes the html wrapper around a note', () => {
    expect(
      strip_markup('<html><body>mintbody against phosphoserine 2 of CTD of RNAPII </body></html>'),
    ).toBe('mintbody against phosphoserine 2 of CTD of RNAPII');
  });
  it('removes tags with attributes, keeps the text, and breaks paragraphs and lines apart', () => {
    expect(
      strip_markup(
        '<html><head><style>p{color:red}</style></head><body><p style="x">one</p><p>two<br/>three <b>four</b></p></body></html>',
      ),
    ).toBe('one two three four');
  });
  it('decodes entities after the tags are gone, so escaped text is never turned into markup', () => {
    expect(strip_markup('<p>beta&nbsp;&amp; lactamase &lt;b&gt;x&lt;/b&gt; &#945;</p>')).toBe(
      'beta & lactamase <b>x</b> \u03b1',
    );
  });
  it('leaves ordinary text, comparison signs and non-strings alone', () => {
    expect(strip_markup('Tm < 60 and > 50')).toBe('Tm < 60 and > 50');
    expect(strip_markup('plain  text')).toBe('plain  text');
    expect(strip_markup(42)).toBe(42);
    expect(strip_markup(undefined)).toBe(undefined);
  });
});
describe('records and features', () => {
  it('store only plain text for names and qualifiers', () => {
    const feature = create_feature({
      type: 'misc_feature',
      segments: [
        {
          start: 0,
          end: 9,
        },
      ],
      qualifiers: {
        note: '<html><body>a &amp; b</body></html>',
        translation: 'MKV',
      },
    });
    expect(feature.qualifiers).toEqual({
      note: 'a & b',
      translation: 'MKV',
    });
    expect(feature.name).toBe('a & b');
    const named = create_feature({
      type: 'CDS',
      name: '<b>egfp</b>',
      segments: [
        {
          start: 0,
          end: 9,
        },
      ],
    });
    expect(named.name).toBe('egfp');
    const record = create_record({
      name: 'p',
      definition: '<html><body>A vector</body></html>',
      seq: 'ACGT',
    });
    expect(record.definition).toBe('A vector');
  });
});
