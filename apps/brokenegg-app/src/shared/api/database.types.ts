export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.15"
  }
  public: {
    Tables: {
      deliveries: {
        Row: {
          created_at: string
          delivered_at: string
          delivered_by: string | null
          id: string
          note: string | null
          request_id: string
          status: string
          suspended_at: string | null
          title: string | null
          updated_at: string
          viewer_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          delivered_at?: string
          delivered_by?: string | null
          id?: string
          note?: string | null
          request_id: string
          status?: string
          suspended_at?: string | null
          title?: string | null
          updated_at?: string
          viewer_id: string
        }
        Update: {
          created_at?: string
          delivered_at?: string
          delivered_by?: string | null
          id?: string
          note?: string | null
          request_id?: string
          status?: string
          suspended_at?: string | null
          title?: string | null
          updated_at?: string
          viewer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "deliveries_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "payment_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      keepalive: {
        Row: {
          id: number
          pinged_at: string
        }
        ComputedFields: never
        Insert: {
          id: number
          pinged_at?: string
        }
        Update: {
          id?: number
          pinged_at?: string
        }
        Relationships: []
      }
      payment_events: {
        Row: {
          actor: string
          created_at: string
          id: number
          payload: NonNullable<Json>
          request_id: string
          type: string
        }
        ComputedFields: never
        Insert: {
          actor: string
          created_at?: string
          id?: never
          payload?: NonNullable<Json>
          request_id: string
          type: string
        }
        Update: {
          actor?: string
          created_at?: string
          id?: never
          payload?: NonNullable<Json>
          request_id?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_events_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "payment_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_refunds: {
        Row: {
          amount: number
          completed_at: string | null
          created_at: string
          failure_reason: string | null
          id: string
          payment_id: string
          portone_cancellation_id: string | null
          reason: string
          requested_by: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          completed_at?: string | null
          created_at?: string
          failure_reason?: string | null
          id?: string
          payment_id: string
          portone_cancellation_id?: string | null
          reason: string
          requested_by?: string | null
          status?: string
        }
        Update: {
          amount?: number
          completed_at?: string | null
          created_at?: string
          failure_reason?: string | null
          id?: string
          payment_id?: string
          portone_cancellation_id?: string | null
          reason?: string
          requested_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_refunds_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_requests: {
        Row: {
          amount: number
          cancel_reason: string | null
          canceled_at: string | null
          client_company: string
          client_email: string | null
          client_name: string | null
          created_at: string
          created_by: string | null
          currency: string
          description: string | null
          expires_at: string
          id: string
          locale: string
          memo: string | null
          paid_at: string | null
          status: string
          title: string
          token: string
          updated_at: string
          work_started_at: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          cancel_reason?: string | null
          canceled_at?: string | null
          client_company: string
          client_email?: string | null
          client_name?: string | null
          created_at?: string
          created_by?: string | null
          currency: string
          description?: string | null
          expires_at: string
          id?: string
          locale?: string
          memo?: string | null
          paid_at?: string | null
          status?: string
          title: string
          token: string
          updated_at?: string
          work_started_at?: string | null
        }
        Update: {
          amount?: number
          cancel_reason?: string | null
          canceled_at?: string | null
          client_company?: string
          client_email?: string | null
          client_name?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string
          description?: string | null
          expires_at?: string
          id?: string
          locale?: string
          memo?: string | null
          paid_at?: string | null
          status?: string
          title?: string
          token?: string
          updated_at?: string
          work_started_at?: string | null
        }
        Relationships: []
      }
      payments: {
        Row: {
          agreed_at: string
          amount: number
          cancelled_amount: number
          created_at: string
          currency: string
          failure_reason: string | null
          id: string
          method: string | null
          paid_at: string | null
          payer_email: string | null
          payer_name: string | null
          pg_provider: string | null
          portone_payment_id: string
          receipt_url: string | null
          request_id: string
          status: string
          terms_version: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          agreed_at: string
          amount: number
          cancelled_amount?: number
          created_at?: string
          currency: string
          failure_reason?: string | null
          id?: string
          method?: string | null
          paid_at?: string | null
          payer_email?: string | null
          payer_name?: string | null
          pg_provider?: string | null
          portone_payment_id: string
          receipt_url?: string | null
          request_id: string
          status?: string
          terms_version: string
          updated_at?: string
        }
        Update: {
          agreed_at?: string
          amount?: number
          cancelled_amount?: number
          created_at?: string
          currency?: string
          failure_reason?: string | null
          id?: string
          method?: string | null
          paid_at?: string | null
          payer_email?: string | null
          payer_name?: string | null
          pg_provider?: string | null
          portone_payment_id?: string
          receipt_url?: string | null
          request_id?: string
          status?: string
          terms_version?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payments_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "payment_requests"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
