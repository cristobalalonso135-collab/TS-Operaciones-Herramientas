-- Documentos de Trade Terms: solo quien ha entrado con el código puede verlos, subirlos o borrarlos.

DROP POLICY IF EXISTS trade_terms_read ON storage.objects;
DROP POLICY IF EXISTS trade_terms_insert ON storage.objects;
DROP POLICY IF EXISTS trade_terms_delete ON storage.objects;

CREATE POLICY trade_terms_read ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'trade-terms');
CREATE POLICY trade_terms_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'trade-terms');
CREATE POLICY trade_terms_delete ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'trade-terms');

-- Comprobación: las tres deben salir con roles = {authenticated}.
SELECT policyname, cmd, roles FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects';
