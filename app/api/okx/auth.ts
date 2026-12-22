import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";

export async function requireSignedInUser(request: NextRequest): Promise<NextResponse | null> {
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) {
    return NextResponse.json({ error: "Sign in to access the OKX demo account." }, { status: 401 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!supabaseUrl || !supabaseKey) {
    return NextResponse.json({ error: "Supabase authentication is not configured." }, { status: 503 });
  }

  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
  const { data, error } = await supabase.auth.getUser(token);

  if (error || !data.user) {
    if (error && error.status !== 401 && error.status !== 403) {
      console.error("Could not validate the signed-in user for an OKX request.", error);
      return NextResponse.json({ error: "Could not verify your sign-in session." }, { status: 503 });
    }
    return NextResponse.json({ error: "Your sign-in session is invalid. Please sign in again." }, { status: 401 });
  }

  return null;
}
