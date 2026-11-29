// Prettier with the Shopify Liquid plugin; CSS in <style>, scripts and the {% schema %} JSON
// are formatted by the bundled postcss and babel plugins. Loaded only when the user asks to format.
export async function formatTemplateBody(body: string): Promise<string> {
  const [prettier, liquid, postcss, babel, estree] = await Promise.all([
    import('prettier/standalone'),
    import('@shopify/prettier-plugin-liquid/standalone'),
    import('prettier/plugins/postcss'),
    import('prettier/plugins/babel'),
    import('prettier/plugins/estree'),
  ]);
  return prettier.format(body, {
    parser: 'liquid-html',
    plugins: [liquid.default ?? liquid, postcss, babel, estree],
    printWidth: 100,
  });
}
