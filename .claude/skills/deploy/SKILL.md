---
name: deploy
description: Build and deploy the Astro site to GitHub Pages. Checks build, verifies output, and checks the existing GitHub Actions workflows (never writes them).
disable-model-invocation: true
---

Deploy the site to GitHub Pages.

## Steps

1. **Pre-flight checks**:
   - Run `npm run check` and `npm run build`, and verify no errors
   - Check `dist/` output size and page count
   - Verify all locale pages exist in output

2. **GitHub Actions workflows**: they already exist. Read them; do not create, replace or rewrite them.
   - `.github/workflows/deploy.yml` runs on every push to `main`: Node 22, `npm ci`, `npm run check`, `npm run build`, then deploys `dist/` to GitHub Pages. If the build or deploy fails on `main`, its `report-failure` job opens a "Deploy failed:" issue.
   - `.github/workflows/ci.yml` runs the same checks (Node 22, `npm run check`, `npm run build`) on each pull request.
   - A change to a workflow file goes in its own pull request, only when the operator asks for it.

3. **Custom domain**: Ensure `public/CNAME` contains `africanpuzzle.com`

4. **Verify**: After push, check deployment status with `gh run list --workflow=deploy.yml`

## Astro Config for GitHub Pages

```ts
// astro.config.mjs
export default defineConfig({
  site: 'https://africanpuzzle.com',
  output: 'static',
});
```
