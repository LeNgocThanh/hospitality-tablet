import * as fs from 'fs';
import * as path from 'path';

export interface ParsedDocument {
  text:     string;
  metadata: {
    filename: string;
    ext:      string;
    sizeKb:   number;
  };
}

export class DocumentParser {

  async parseFile(filePath: string): Promise<ParsedDocument> {
    const ext      = path.extname(filePath).toLowerCase();
    const filename = path.basename(filePath);
    const sizeKb   = Math.round(fs.statSync(filePath).size / 1024);

    let text: string;

    switch (ext) {
      case '.txt':
      case '.md':
        text = await this._parseTxt(filePath);
        break;
      case '.json':
        text = await this._parseJson(filePath);
        break;
      case '.pdf':
        text = await this._parsePdf(filePath);
        break;
      case '.docx':
        text = await this._parseDocx(filePath);
        break;
      default:
        throw new Error(`Unsupported file type: ${ext}`);
    }

    return { text, metadata: { filename, ext, sizeKb } };
  }

  async parseText(text: string, filename = 'inline.txt'): Promise<ParsedDocument> {
    return {
      text,
      metadata: { filename, ext: '.txt', sizeKb: Math.round(text.length / 1024) },
    };
  }

  // ─── Parsers ─────────────────────────────────────────────────────────────────

  private async _parseTxt(filePath: string): Promise<string> {
    return fs.readFileSync(filePath, 'utf-8');
  }

  private async _parseJson(filePath: string): Promise<string> {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const data = JSON.parse(raw);
    // Nếu là array of objects → chuyển thành text có cấu trúc
    if (Array.isArray(data)) {
      return data.map(item => this._objectToText(item)).join('\n\n');
    }
    return this._objectToText(data);
  }

  private async _parsePdf(filePath: string): Promise<string> {
    const pdfParse = require('pdf-parse');
    const buffer   = fs.readFileSync(filePath);
    const data     = await pdfParse(buffer);
    return data.text;
  }

  private async _parseDocx(filePath: string): Promise<string> {
    const mammoth = require('mammoth');
    const result  = await mammoth.extractRawText({ path: filePath });
    return result.value;
  }

  private _objectToText(obj: Record<string, any>, prefix = ''): string {
    return Object.entries(obj)
      .map(([key, val]) => {
        const label = prefix ? `${prefix}.${key}` : key;
        if (typeof val === 'object' && val !== null && !Array.isArray(val)) {
          return this._objectToText(val, label);
        }
        if (Array.isArray(val)) {
          return `${label}: ${val.join(', ')}`;
        }
        return `${label}: ${val}`;
      })
      .join('\n');
  }
}
