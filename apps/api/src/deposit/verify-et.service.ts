import { Injectable, Logger, HttpException, HttpStatus } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

@Injectable()
export class VerifyEtService {
  private readonly logger = new Logger(VerifyEtService.name);
  
  private readonly verifyEtApiUrl = process.env.VERIFY_ET_API_URL || 'https://verify.et'; 
  private readonly apiKey = process.env.VERIFY_ET_API_KEY || '';

  constructor(private readonly httpService: HttpService) {
    if (!this.apiKey) {
      this.logger.warn('VERIFY_ET_API_KEY is not defined in environment variables.');
    }
  }

  private sanitizeAmount(val: string | number | undefined | null): number {
    if (val === undefined || val === null) return NaN;
    if (typeof val === 'number') return val;
    
    const cleanStr = String(val).replace(/,/g, '').replace(/[^0-9.-]/g, '');
    return parseFloat(cleanStr);
  }

  private extractVerificationDetails(responseData: any) {
    let target = responseData?.verification || responseData?.data;

    if (Array.isArray(target)) {
      target = target.length > 0 ? target[0] : {};
    }

    const processingStatus = (target?.processingStatus || responseData?.processingStatus || '').toLowerCase();
    const status = (target?.status || responseData?.status || target?.result?.status || '').toLowerCase();
    const verified = target?.verified === true || responseData?.verified === true || target?.result?.verified === true || status === 'verified' || status === 'success';
    
    // Deep check for amount across CBE and Telebirr response structures
    const rawAmount = 
      target?.amount ?? 
      target?.result?.amount ?? 
      responseData?.amount ?? 
      responseData?.verification?.result?.amount ??
      (Array.isArray(responseData?.data) && responseData.data[0]?.amount);

    const errorMessage = target?.errorMessage || responseData?.errorMessage || target?.result?.errorMessage;

    return {
      processingStatus,
      status,
      verified,
      amount: this.sanitizeAmount(rawAmount),
      errorMessage,
      isPending: processingStatus === 'queued' || processingStatus === 'running' || status === 'pending'
    };
  }

  async validateTransaction(
    bankReference: string, 
    expectedAmount: string | number,
    bank: string = 'telebirr',
    accountSuffix?: string 
  ): Promise<boolean> {
    try {
      const requestPayload: Record<string, string> = { bank: bank.toLowerCase() };
      
      if (bank.toLowerCase() === 'cbe') {
        requestPayload.reference = bankReference;
        requestPayload.referenceNumber = bankReference;
        
        const suffix = accountSuffix || process.env.CBE_ACCOUNT_SUFFIX;
        if (suffix) {
          requestPayload.accountSuffix = suffix;
          requestPayload.suffix = suffix;
        }
      } else {
        requestPayload.transactionNumber = bankReference;
      }

      // 1. Initial Request
      const response = await firstValueFrom(
        this.httpService.post<any>(
          `${this.verifyEtApiUrl}/api/verify?waitMs=5000`, 
          requestPayload,
          { headers: { 'x-api-key': this.apiKey, 'Content-Type': 'application/json' } }
        )
      );
      
      let responseData = response.data;
      this.logger.debug(`Initial Verify.ET Response: ${JSON.stringify(responseData)}`);

      const pollPath = 
        responseData.links?.statusUrl || 
        responseData.statusUrl || 
        (responseData.requestId ? `/api/verify/${responseData.requestId}` : null);

      let details = this.extractVerificationDetails(responseData);

      // 2. Polling Loop
      let attempts = 0;
      const maxAttempts = 15;

      while (attempts < maxAttempts && details.isPending) {
        attempts++;
        if (!pollPath) break;

        const pollMs = responseData.links?.pollAfterMs || 2000;
        this.logger.debug(
          `Transaction ${bankReference} status: [${details.processingStatus || details.status}]. Waiting ${pollMs}ms (Attempt ${attempts}/${maxAttempts})...`
        );
        await sleep(pollMs);

        const pollResponse = await firstValueFrom(
          this.httpService.get<any>(
            `${this.verifyEtApiUrl}${pollPath}`,
            { headers: { 'x-api-key': this.apiKey } }
          )
        );
        
        responseData = pollResponse.data;
        this.logger.debug(`Poll ${attempts} Response: ${JSON.stringify(responseData)}`);
        
        details = this.extractVerificationDetails(responseData);

        if (details.errorMessage) {
          this.logger.warn(`Verify.ET status message: ${details.errorMessage}`);
        }
      }

      // 3. Clean and Compare Amounts
      const expected = this.sanitizeAmount(expectedAmount);
      const actual = details.amount;

      if (isNaN(expected)) {
        this.logger.error(`Invalid expectedAmount passed to VerifyEtService: "${expectedAmount}"`);
      }

      // 4. Final Validation
      if (details.verified && !isNaN(actual) && !isNaN(expected) && actual === expected) {
        this.logger.log(`Transaction ${bankReference} verified successfully. Amount: ETB ${actual}`);
        return true;
      }
      
      this.logger.warn(
        `Transaction verification incomplete/mismatch for ref: ${bankReference}. ` +
        `Status: ${details.status || details.processingStatus || 'unknown'}, Verified: ${details.verified}. ` +
        `Expected Amount: ${isNaN(expected) ? 'NaN' : expected}, Actual Amount: ${isNaN(actual) ? 'N/A' : actual}`
      );
      return false;

    } catch (error: any) {
      this.logger.debug(`Raw Verify.ET Error Response: ${JSON.stringify(error.response?.data)}`);
      const errorMessage = error.response?.data?.message || error.message;
      this.logger.error(`Verify.et API Error: ${errorMessage}`);
      throw new HttpException('Third-party verification failed', HttpStatus.BAD_GATEWAY);
    }
  }
}