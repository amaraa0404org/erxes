import { deflateSync } from 'node:zlib';

/** A page's picture, as the scanner stored it. */
interface Picture {
  width: number;
  height: number;
  /** Its colours, and how its data is packed. */
  coding: string;
  data: Buffer;
}

const grey = (width: number, height: number, pixels: Buffer): Picture => ({
  width,
  height,
  coding: '/ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode',
  data: deflateSync(pixels, { level: 1 }),
});

/** A flat grey of its own for each page. */
const flat = (page: number) => grey(2, 2, Buffer.alloc(4, 255 - page * 8));

const packed = (...lines: string[]) => Buffer.from(lines.join(''), 'base64');

const SMALL = { width: 120, height: 170 };

/** What scanners and phones store a page as. */
export const PICTURES = {
  /** Paper is never one colour, so without loss an A4 page at 300 dpi stays large. */
  'a grey A4 page at 300 dpi, without loss': () =>
    grey(
      2480,
      3508,
      Buffer.from(Uint8Array.from({ length: 2480 * 3508 }, (_, at) => 235 + ((at * at) % 21))),
    ),
  'a black and white fax': (): Picture => ({
    ...SMALL,
    coding:
      '/ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /CCITTFaxDecode /DecodeParms << /K -1 /Columns 120 /Rows 170 >>',
    data: packed(
      'JqB4FH////yGNpP////////////////x//////IY2D/mEXRdF0XRdF0XRdF0XRdF0XRdF0XRdF0XRdF0XRdF0XRdBFD4iIiI',
      'iIiIiIiIiIiIiIj//+Qxuv+YRdF0XRdF0XRdF0XRdF0XRdF0XRdF0XRdF0XRdF0XQIp8RERERERERERERERERH//8hjZH8wi',
      '6Loui6Loui6Loui6Loui6Loui6Loui6Loui6LriIiIiIiIiIiIiIiIj//+Qxv/5hF0XRdF0XRdF0XRdF0XRdF0XRdF0XRdF0',
      'XRdBFD4iIiIiIiIiIiIiIiP//5DG3/mEXRdF0XRdF0XRdF0XRdF0XRdF0XRdF0XQIp8REREREREREREREf//yGDL+YRdF0XR',
      'dF0XRdF0XRdF0XRdF0XRdF0XXEREREREREREREf//yGFn+YRdF0XRdF0XRdF0XRdF0XRdF0XRdBFD4iIiIiIiIiIiI///kMK',
      'n8wi6Loui6Loui6Loui6Loui6LoEU+IiIiIiIiIiI////////ABABA==',
    ),
  }),
  'a JPEG 2000': (): Picture => ({
    ...SMALL,
    coding: '/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /JPXDecode',
    data: packed(
      'AAAADGpQICANCocKAAAAFGZ0eXBqcDIgAAAAAGpwMiAAAAAtanAyaAAAABZpaGRyAAAAqgAAAHgAAwcHAAAAAAAPY29scgEA',
      'AAAAABAAAAOnanAyY/9P/1EALwAAAAAAeAAAAKoAAAAAAAAAAAAAAHgAAACqAAAAAAAAAAAAAwcBAQcBAQcBAf9SAAwAAAAB',
      'AAUEBAAB/1wAE0BASEhQSEhQSEhQSEhQSEhQ/2QAJQABQ3JlYXRlZCBieSBPcGVuSlBFRyB2ZXJzaW9uIDIuNS40/5AACgAA',
      'AAADIAAB/5PfMTAOejydR+Ib5hS/LTINJEQNSUJc3zEwDno8nUfiG+YUvy0yDSREDUlCXN8xMA56PJ1H4hvmFL8tMg0kRA1J',
      'QlzfOJnwEx8I4CEHoUMDsfeHUBaaJjOhG1yU9SA7oTiri8nfOJnwEx8I4CEHoUMDsfeHUBaaJjOhG1yU9SA7oTiri8nfOJnw',
      'Ex8I4CEHoUMDsfeHUBaaJjOhG1yU9SA7oTiri8nPhMnlQAoYO3vny+yDDaCpIx1A4hzsGx+fQlR+qMOAFPx0YYsuP8+EyeVA',
      'Chg7e+fL7IMNoKkjHUDiHOwbH59CVH6ow4AU/HRhiy4/z4TJ5UAKGDt758vsgw2gqSMdQOIc7Bsfn0JUfqjDgBT8dGGLLj/O',
      'n3wVgBkcoUz+EajDNKxnaD4FFYc/ngnwOmmzCzW6kt+0rjEO32r0BfXFQfxLzHMEOBGBDWLAM8ilsH8UQ2PDzp98FYAZHKFM',
      '/hGowzSsZ2g+BRWHP54J8Dppsws1upLftK4xDt9q9AX1xUH8S8xzBDgRgQ1iwDPIpbB/FENjw86ffBWAGRyhTP4RqMM0rGdo',
      'PgUVhz+eCfA6abMLNbqS37SuMQ7favQF9cVB/EvMcwQ4EYENYsAzyKWwfxRDY8OnaoCu3obOfO1XT9HxNHUoI5ujMds1fDaD',
      'sGXPdumZZ3fCULzGqy1TB9/yqWunaoCu3obOfO1XT9HxNHUoI5ujMds1fDaDsGXPdumZZ3fCULzGqy1TB9/yqWunaoCu3obO',
      'fO1XT9HxNHUoI5ujMds1fDaDsGXPdumZZ3fCULzGqy1TB9/yqWuz2qq4suQvF0JkKsiYzURlkjAGzogUWFT04D7iwXwnkMyI',
      'uqEEIEnmzQgLl9RPOZs5lFWCUVlxmU3aeouz2qq4suQvF0JkKsiYzURlkjAGzogUWFT04D7iwXwnkMyIuqEEIEnmzQgLl9RP',
      'OZs5lFWCUVlxmU3aeouz2qq4suQvF0JkKsiYzURlkjAGzogUWFT04D7iwXwnkMyIuqEEIEnmzQgLl9RPOZs5lFWCUVlxmU3a',
      'eov/2Q==',
    ),
  }),
  'a JPEG': (): Picture => ({
    ...SMALL,
    coding: '/ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /DCTDecode',
    data: packed(
      '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABsSFBcUERsXFhceHBsgKEIrKCUlKFE6PTBCYFVlZF9VXVtqeJmBanGQc1tdhbWG',
      'kJ6jq62rZ4C8ybqmx5moq6T/wAALCACqAHgBAREA/8QAGwABAAIDAQEAAAAAAAAAAAAAAAIEAQMFBgf/xAAzEAABAgUDBAAE',
      'BQQDAQAAAAAAAQIDBBVU0QURkxSSotISITE1BkFRYbJxc4GCEyJCkf/aAAgBAQAAPwD0wAAAAAAAIuc1jVe9yNa1N1VV2REK',
      '9Skb2W5W5FSkb2W5W5FSkb2W5W5FSkb2W5W5FSkb2W5W5FSkb2W5W5FSkb2W5W5FSkb2W5W5FSkb2W5W5FSkb2W5W5FSkb2W',
      '5W5N8KJDjMSJCe17F+jmrui/5Jgq6p9rm/7L/wCKnz0AAAAA9z+G/sct/t/JTpgq6p9rm/7L/wCKnz0AAAAA9z+G/sct/t/J',
      'Tpgq6p9rm/7L/wCKnz0AAAAA9z+G/sct/t/JTpgi5rXtVj2o5rk2VFTdFQr02RspbibgU2RspbibgU2RspbibgU2RspbibgU',
      '2RspbibgU2RspbibgU2RspbibgU2RspbibgU2RspbibgU2RspbibgU2Rspbibg3wocOCxIcJjWMT6NamyJ/gmAAAAAAAAQjr',
      'EbBiLBajoiNVWIv0VdvkcnqdfsZfuT2HU6/Yy/cnsOp1+xl+5PYdTr9jL9yew6nX7GX7k9h1Ov2Mv3J7DqdfsZfuT2HU6/Yy',
      '/cnsOp1+xl+5PYdTr9jL9yexZ0+NqcSM5J6XhQofw7orF+e+6fuv7nQAMOc1jVc5Ua1E3VVXZEQr1CSvJfkbkVCSvJfkbkVC',
      'SvJfkbkVCSvJfkbkVCSvJfkbkVCSvJfkbkVCSvJfkbkVCSvJfkbkVCSvJfkbkVCSvJfkbksgAjEhtiw3Q3pux6K1yfqilCha',
      'bbebsihabbebsihabbebsihabbebsihabbebsihabbebsihabbebsihabbebsihabbebsihabbebsnRABCOsRsGIsFqOiI1V',
      'Yi/RV2+Ryep1+xl+5PYdTr9jL9yew6nX7GX7k9h1Ov2Mv3J7DqdfsZfuT2HU6/Yy/cnsOp1+xl+5PYdTr9jL9yew6nX7GX7k',
      '9i/p75yJBcs9CZCifFsiMX5bbJ+6/uWgAYc5rGq5yo1qJuqquyIhXqEleS/I3IqEleS/I3IqEleS/I3IqEleS/I3IqEleS/I',
      '3IqEleS/I3IqEleS/I3IqEleS/I3JKHOSsV6MhzMF71+jWvRVU3gAEYkNsWG6G9N2PRWuT9UUoULTbbzdkULTbbzdkULTbbz',
      'dkULTbbzdkULTbbzdkULTbbzdkULTbbzdkULTbbzdk2S+kyMtGbGgwPhiN32X43L+W35qXQACEdYjYMRYLUdERqqxF+irt8j',
      'k9Tr9jL9yew6nX7GX7k9h1Ov2Mv3J7DqdfsZfuT2HU6/Yy/cnsOp1+xl+5PYdTr9jL9yew6nX7GX7k9jrQFiOgw1jNRsRWor',
      '0T6Iu3zJgAGHOaxqucqNaibqqrsiIV6hJXkvyNyKhJXkvyNyKhJXkvyNyKhJXkvyNyKhJXkvyNyKhJXkvyNyKhJXkvyNybIM',
      'xBj7/wDDGhxPh+vwORdv/htAABGJDbFhuhvTdj0Vrk/VFKFC02283ZFC02283ZFC02283ZFC02283ZFC02283ZFC02283ZFC',
      '02283ZLEpIy0l8fTQ/g+Pb4v+yrvt/X+pZAABCOsRsGIsFqOiI1VYi/RV2+Ryep1+xl+5PYdTr9jL9yew6nX7GX7k9h1Ov2M',
      'v3J7DqdfsZfuT2HU6/Yy/cnsTgTGtujQ0jScBsNXIj1RU3RN/n/6OsAAAYc5rGq5yo1qJuqquyIhXqEleS/I3IqEleS/I3Iq',
      'EleS/I3IqEleS/I3IqEleS/I3IqEleS/I3JvhxGRWI+G9r2L9HNXdFJAAAEYkNsWG6G9N2PRWuT9UUoULTbbzdkULTbbzdkU',
      'LTbbzdkULTbbzdkULTbbzdkULTbbzdkuS8CFLQWwYLfhht32TdV/Pf8AM2gAAAAAAAAAAAAAAAAAAAAAAAAH/9k=',
    ),
  }),
};

export const damaged = (): Picture => ({
  ...SMALL,
  coding: '/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode',
  data: Buffer.from('not a picture'),
});

const stream = (dictionary: string, data: Buffer) =>
  Buffer.concat([
    Buffer.from(`<< ${dictionary} /Length ${data.length} >>\nstream\n`),
    data,
    Buffer.from('\nendstream'),
  ]);

const imageOf = ({ width, height, coding, data }: Picture) =>
  stream(`/Type /XObject /Subtype /Image /Width ${width} /Height ${height} ${coding}`, data);

/** What is on a page: a picture that fills it, lines of text over it, both or nothing. */
interface PageOf {
  picture?: Picture;
  lines?: string[];
}

const drawingOf = ({ picture, lines = [] }: PageOf) =>
  Buffer.from(
    [
      ...(picture ? ['q 200 0 0 200 0 0 cm /Im0 Do Q'] : []),
      ...lines.map((line, index) => `BT /F1 5 Tf 10 ${190 - index * 8} Td (${line}) Tj ET`),
    ].join('\n'),
  );

/** A valid PDF with these pages. */
export const pdfOf = (pages: PageOf[]) => {
  const FONT = 3;
  const FIRST = 4;
  const pageIds = pages.map((_, index) => FIRST + index * 3);

  const objects: Buffer[] = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from(
      `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    ),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'),
    ...pages.flatMap((page, index) => {
      const id = FIRST + index * 3;
      const image = page.picture ? `/XObject << /Im0 ${id + 1} 0 R >>` : '';

      return [
        Buffer.from(
          `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 ${FONT} 0 R >> ${image} >> /Contents ${id + 2} 0 R >>`,
        ),
        page.picture ? imageOf(page.picture) : Buffer.from('null'),
        stream('', drawingOf(page)),
      ];
    }),
  ];

  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n')];
  let offset = chunks[0]?.length ?? 0;

  const entries = objects.map((object, index) => {
    const line = `${String(offset).padStart(10, '0')} 00000 n \n`;

    const part = Buffer.concat([
      Buffer.from(`${index + 1} 0 obj\n`),
      object,
      Buffer.from('\nendobj\n'),
    ]);

    chunks.push(part);
    offset += part.length;

    return line;
  });

  const xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${entries.join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF\n`;

  chunks.push(Buffer.from(xref));

  return Buffer.concat(chunks);
};

/**
 * A valid PDF whose every page is one picture, with no text: a flat grey, or what `pictureOf` gives
 * the page (counted from 1).
 */
export const scannedPdf = (pages = 1, pictureOf: (page: number) => Picture = flat) =>
  pdfOf(Array.from({ length: pages }, (_, index) => ({ picture: pictureOf(index + 1) })));

/** The lines of a typed page of a contract. */
export const typed = (what: string) =>
  Array.from({ length: 6 }, (_, index) => `${index + 1}. ${what}, as both parties agreed.`);
