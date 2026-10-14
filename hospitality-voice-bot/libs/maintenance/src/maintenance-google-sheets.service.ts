import { Injectable, Logger } from '@nestjs/common';
import { createSign } from 'crypto';
import { MaintenanceTicket, MaintenanceTicketEvent } from './entities/maintenance.entity';

export type MaintenanceGoogleSheetsConfig = {
  enabled?: boolean;
  spreadsheetId?: string;
  serviceAccountEmail?: string;
  privateKey?: string;
  ticketsSheetName?: string;
  timelineSheetName?: string;
};

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const TICKETS_HEADERS = [
  'Synced at',
  'Ticket code',
  'Ticket ID',
  'Status',
  'Severity',
  'Response due at',
  'Completion due at',
  'Responded at',
  'Location',
  'Room',
  'Area',
  'Asset',
  'Reporter',
  'Phone',
  'Description',
  'Assigned user',
  'Assigned department',
  'Approval status',
  'Material count',
  'Labor count',
  'Cost summary',
  'Created at',
  'Updated at',
  'Last event',
];
const TIMELINE_HEADERS = [
  'Synced at',
  'Ticket code',
  'Ticket ID',
  'Event ID',
  'Event type',
  'Stage',
  'From status',
  'To status',
  'Actor',
  'Note',
  'Materials',
  'Labor',
  'Cost',
  'Approval',
  'Attachments',
  'Event at',
];

@Injectable()
export class MaintenanceGoogleSheetsService {
  private readonly logger = new Logger(MaintenanceGoogleSheetsService.name);
  private accessToken?: { token: string; expiresAt: number };
  private ensuredSheets = new Set<string>();

  async syncEvent(ticket: MaintenanceTicket, event: MaintenanceTicketEvent, config?: MaintenanceGoogleSheetsConfig) {
    if (!this.isConfigured(config)) return;
    const ticketsSheetName = config.ticketsSheetName?.trim() || 'Maintenance Tickets';
    const timelineSheetName = config.timelineSheetName?.trim() || 'Maintenance Timeline';
    const token = await this.getAccessToken(config);

    await this.ensureSheet(config.spreadsheetId!, ticketsSheetName, TICKETS_HEADERS, token);
    await this.ensureSheet(config.spreadsheetId!, timelineSheetName, TIMELINE_HEADERS, token);
    await this.appendRows(config.spreadsheetId!, ticketsSheetName, [this.ticketRow(ticket, event)], token);
    await this.appendRows(config.spreadsheetId!, timelineSheetName, [this.timelineRow(ticket, event)], token);
  }

  private isConfigured(config?: MaintenanceGoogleSheetsConfig): config is Required<Pick<MaintenanceGoogleSheetsConfig, 'spreadsheetId' | 'serviceAccountEmail' | 'privateKey'>> & MaintenanceGoogleSheetsConfig {
    return Boolean(config?.enabled && config.spreadsheetId?.trim() && config.serviceAccountEmail?.trim() && config.privateKey?.trim());
  }

  private async getAccessToken(config: Required<Pick<MaintenanceGoogleSheetsConfig, 'serviceAccountEmail' | 'privateKey'>>) {
    if (this.accessToken && this.accessToken.expiresAt > Date.now() + 60_000) return this.accessToken.token;
    const issuedAt = Math.floor(Date.now() / 1000);
    const assertion = this.signJwt({
      iss: config.serviceAccountEmail,
      scope: SHEETS_SCOPE,
      aud: TOKEN_URL,
      exp: issuedAt + 3600,
      iat: issuedAt,
    }, config.privateKey);
    const response = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    });
    if (!response.ok) {
      const body = await response.text();
      throw new Error(`GOOGLE_SHEETS_TOKEN_FAILED:${response.status}:${body.slice(0, 200)}`);
    }
    const json = await response.json() as { access_token: string; expires_in?: number };
    this.accessToken = { token: json.access_token, expiresAt: Date.now() + Number(json.expires_in ?? 3600) * 1000 };
    return json.access_token;
  }

  private signJwt(payload: Record<string, any>, privateKey: string) {
    const header = this.base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const body = this.base64Url(JSON.stringify(payload));
    const data = `${header}.${body}`;
    const signer = createSign('RSA-SHA256');
    signer.update(data);
    signer.end();
    const signature = signer.sign(privateKey.replace(/\\n/g, '\n'), 'base64url');
    return `${data}.${signature}`;
  }

  private async ensureSheet(spreadsheetId: string, sheetName: string, headers: string[], token: string) {
    const key = `${spreadsheetId}:${sheetName}`;
    if (this.ensuredSheets.has(key)) return;
    const metadata = await this.sheetsFetch<{ sheets?: Array<{ properties?: { title?: string } }> }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties.title`,
      token,
    );
    const exists = metadata.sheets?.some(sheet => sheet.properties?.title === sheetName);
    if (!exists) {
      await this.sheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({ requests: [{ addSheet: { properties: { title: sheetName } } }] }),
        },
      );
    }
    const headerRange = `${this.quoteSheetName(sheetName)}!A1:Z1`;
    const values = await this.sheetsFetch<{ values?: string[][] }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(headerRange)}`,
      token,
    );
    if (!values.values?.length) {
      await this.sheetsFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(headerRange)}?valueInputOption=USER_ENTERED`,
        token,
        { method: 'PUT', body: JSON.stringify({ values: [headers] }) },
      );
    }
    this.ensuredSheets.add(key);
  }

  private async appendRows(spreadsheetId: string, sheetName: string, rows: any[][], token: string) {
    const range = `${this.quoteSheetName(sheetName)}!A:Z`;
    await this.sheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
      token,
      { method: 'POST', body: JSON.stringify({ values: rows }) },
    );
  }

  private async sheetsFetch<T = any>(url: string, token: string, init: RequestInit = {}): Promise<T> {
    const response = await fetch(url, {
      ...init,
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        ...(init.headers ?? {}),
      },
    });
    if (!response.ok) {
      const body = await response.text();
      throw new Error(`GOOGLE_SHEETS_API_FAILED:${response.status}:${body.slice(0, 200)}`);
    }
    return response.json() as Promise<T>;
  }

  private ticketRow(ticket: MaintenanceTicket, event: MaintenanceTicketEvent) {
    return [
      new Date().toISOString(),
      ticket.ticketCode,
      ticket.id,
      ticket.status,
      ticket.severity,
      this.formatDate(ticket.responseDueAt),
      this.formatDate(ticket.completionDueAt),
      this.formatDate(ticket.respondedAt),
      ticket.locationType,
      ticket.roomNumber ?? '',
      ticket.area ?? '',
      ticket.assetCode ?? '',
      ticket.reporterName ?? '',
      ticket.reporterPhone ?? '',
      ticket.description ?? this.pickLocalizedText(ticket.title),
      ticket.assignedUserName ?? ticket.assignedUserId ?? '',
      ticket.assignedDepartmentKey ?? '',
      ticket.approvalStatus ?? '',
      ticket.materials?.length ?? 0,
      ticket.laborItems?.length ?? 0,
      this.stringify(ticket.costSummary),
      this.formatDate(ticket.createdAt),
      this.formatDate(ticket.updatedAt),
      event.eventType,
    ];
  }

  private timelineRow(ticket: MaintenanceTicket, event: MaintenanceTicketEvent) {
    return [
      new Date().toISOString(),
      ticket.ticketCode,
      ticket.id,
      event.id,
      event.eventType,
      event.stage ?? '',
      event.fromStatus ?? '',
      event.toStatus ?? '',
      event.actor ?? '',
      event.note ?? '',
      this.stringify(event.materials),
      this.stringify(event.laborItems),
      this.stringify(event.cost),
      this.stringify(event.approval),
      this.stringify(event.attachments),
      this.formatDate(event.createdAt),
    ];
  }

  private quoteSheetName(sheetName: string) {
    return `'${sheetName.replace(/'/g, "''")}'`;
  }

  private stringify(value: any) {
    if (!value || (Array.isArray(value) && value.length === 0)) return '';
    if (typeof value === 'string') return value;
    try {
      return JSON.stringify(value);
    } catch (error) {
      this.logger.warn(`Cannot stringify Google Sheets cell: ${error instanceof Error ? error.message : String(error)}`);
      return '';
    }
  }

  private formatDate(value?: Date) {
    return value ? new Date(value).toISOString() : '';
  }

  private pickLocalizedText(value: any) {
    if (!value) return '';
    if (typeof value === 'string') return value;
    return value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
  }

  private base64Url(value: string) {
    return Buffer.from(value).toString('base64url');
  }
}
