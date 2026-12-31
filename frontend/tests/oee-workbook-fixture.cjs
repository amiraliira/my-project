const { crc32, deflateRawSync } = require('node:zlib');
// Build tiny, synthetic XLSX packages in memory, including intentionally bad ZIPs.
function zip(parts) {
  const local = [], central = [];
  let offset = 0;
  for (const [filename, value, options = {}] of parts) {
    const name = Buffer.from(filename), raw = Buffer.from(value);
    const bytes = options.store ? raw : deflateRawSync(raw);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(options.store ? 0 : 8, 8);
    header.writeUInt32LE(options.crc ?? crc32(raw), 14);
    header.writeUInt32LE(bytes.length, 18);
    header.writeUInt32LE(options.size ?? raw.length, 22);
    header.writeUInt16LE(name.length, 26);
    const index = Buffer.alloc(46);
    index.writeUInt32LE(0x02014b50);
    header.copy(index, 6, 4);
    index.writeUInt32LE(offset, 42);
    local.push(header, name, bytes);
    central.push(index, name);
    offset += header.length + name.length + bytes.length;
  }
  const end = Buffer.alloc(22), directory = Buffer.concat(central);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(parts.length, 8);
  end.writeUInt16LE(parts.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}

function row(n, cells) {
  return '<row r="' + n + '">' + cells.map((v, i) => {
    const ref = String.fromCharCode(65 + i) + n;
    if (v == null) return '';
    if (typeof v === 'string') return '<c r="' + ref + '" t="inlineStr"><is><t>' + v + '</t></is></c>';
    if (typeof v === 'number') return '<c r="' + ref + '"><v>' + v + '</v></c>';
    return '<c r="' + ref + '" ' + v.xml + '</c>';
  }).join('') + '</row>';
}

function workbook(tabs) {
  const sheetTags = [], rels = [], parts = [];
  for (const [name, rows] of tabs) {
    const n = parts.length + 1, monthly = name === 'کل';
    const header = monthly
      ? ['نام دستگاه', 'شماره', 'توقفات', null, 'تعداد خرابی', null, 'مجموع']
      : ['نام دستگاه', 'شماره', 'ساعت شروع', 'ساعت پایان', 'توقفات', 'علت', 'ساعت شروع'];
    const file = 'worksheets/sheet' + n + '.xml';
    sheetTags.push('<sheet name="' + name + '" r:id="r' + n + '"/>');
    rels.unshift('<Relationship Id="r' + n + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="' + (monthly ? '/xl/' : '') + file + '"/>');
    const data = row(3, header) + row(4, [null, 'دستگاه', monthly ? 'فنی' : null, null, monthly ? null : 'فنی', null, monthly ? 'کارکرد' : null]) + rows.map((cells, i) => row(5 + i, cells)).join('');
    parts.push(['xl/' + file, '<worksheet><sheetData>' + data + '</sheetData></worksheet>']);
  }
  parts.push(['xl/workbook.xml', '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + sheetTags.join('') + '</sheets></workbook>', { store: true }]);
  parts.push(['xl/_rels/workbook.xml.rels', '<Relationships>' + rels.join('') + '</Relationships>']);
  parts.push(['xl/sharedStrings.xml', '<sst><si><r><t>آز</t></r><r><t>مایش</t></r></si></sst>']);
  return parts;
}

module.exports = { zip, workbook };
