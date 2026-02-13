declare module "vercel" {
  // Minimal type declarations to satisfy TypeScript in this project.
  export interface VercelRequest {
    method?: string;
    body?: any;
    [key: string]: any;
  }

  export interface VercelResponse {
    status: (code: number) => VercelResponse;
    json: (body: any) => VercelResponse;
    [key: string]: any;
  }
}

