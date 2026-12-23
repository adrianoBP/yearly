import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { lastValueFrom } from 'rxjs';

export type HTTPRequestType = 'get' | 'post' | 'patch' | 'delete';

@Injectable({ providedIn: 'root' })
export class HttpService {
  constructor(private httpClient: HttpClient) {}

  async request<T>(method: HTTPRequestType, url: string, headers: Record<string, string> = {}, body: unknown = null): Promise<T> {
    try {
      return await lastValueFrom(this.httpClient.request<T>(method, url, { headers, body }));
    } catch (err: any) {
      if (err.name == 'HttpErrorResponse') {
        if (err.status == 401) throw 'Unauthorized';
        // Google APIs put the reason under error.message
        throw err.error?.Message ?? err.error?.error?.message ?? `Request failed (${err.status})`;
      }
      throw err;
    }
  }
}
