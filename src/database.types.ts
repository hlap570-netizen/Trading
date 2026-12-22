export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export interface Database {
  public: {
    Tables: {
      paper_accounts: {
        Row: {
          user_id: string;
          account: Json;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          account: Json;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          account?: Json;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}
