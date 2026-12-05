import { createClient } from '@/lib/supabase/server';
import { NextRequest, NextResponse } from 'next/server';
import { validateRequestBody } from '@/lib/validation/requestBody';
import { posOrderUpdateSchema } from '@/lib/validation/requestSchemas';
import { posService } from '@/lib/services/pos/posService';
import { z } from 'zod';

const TABLA = 'pos_orders';

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'Identificador de venta no válido.' }, { status: 400 });
  }

  try {
    const receipt = await posService.getReceipt(id);
    if (!receipt) {
      return NextResponse.json({ error: 'Venta no encontrada.' }, { status: 404 });
    }
    return NextResponse.json(receipt, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('GET /api/pos/[id] error:', error);
    return NextResponse.json(
      { error: 'No se pudo cargar el comprobante completo.' },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const parsedBody = await validateRequestBody(
      request,
      posOrderUpdateSchema
    );
    if (!parsedBody.success) return parsedBody.response;

    const supabase = createClient();
    const { data, error } = await supabase
      .from(TABLA)
      .update(parsedBody.data)
      .eq('id', (await params).id)
      .select();
    if (error) throw error;
    return NextResponse.json(data[0]);
  } catch (error) {
    console.error('PUT /api/pos/[id] error:', error);
    return NextResponse.json({ error: 'Error' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const supabase = createClient();
    const { error } = await supabase.from(TABLA).delete().eq('id', (await params).id);
    if (error) throw error;
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('DELETE /api/pos/[id] error:', error);
    return NextResponse.json({ error: 'Error' }, { status: 500 });
  }
}
