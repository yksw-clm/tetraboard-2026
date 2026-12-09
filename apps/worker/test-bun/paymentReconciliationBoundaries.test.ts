import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import ts from "typescript";

const root = new URL("../src/", import.meta.url);
const entryByImport = new Map([
  ["reconcileAllPayments", "adapters/payments/stripeAccountBinding.ts"],
  ["reconcileDuePayments", "adapters/payments/stripeAccountBinding.ts"],
  ["reconcileSubscription", "adapters/payments/stripeAccountBinding.ts"],
  ["StripePaymentProcessor", "adapters/payments/stripeAccountBinding.ts"],
  ["confirmMissingPayment", "adapters/payments/confirmMissingSubscription.ts"],
  ["getOrStartScheduledReconciliationRun", "adapters/payments/reconciliation.ts"],
  ["advanceScheduledReconciliationRun", "adapters/payments/reconciliation.ts"],
]);

test("Stripe を根拠とする決済書き込みの入口を、接続先を確認するアダプターに集約する", () => {
  const imports = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".ts"))
    .flatMap((file) => {
      const source = ts.createSourceFile(
        file,
        readFileSync(new URL(file, root), "utf8"),
        ts.ScriptTarget.Latest,
      );
      return source.statements.flatMap((statement) => {
        if (!ts.isImportDeclaration(statement)) return [];
        const bindings = statement.importClause?.namedBindings;
        if (!bindings || !ts.isNamedImports(bindings)) return [];
        return bindings.elements
          .map(({ name, propertyName }) => (propertyName ?? name).text)
          .filter((name) => entryByImport.has(name))
          .map((name) => `${name} ${file}`);
      });
    });
  expect(imports.sort()).toEqual(
    [...entryByImport].map(([name, file]) => `${name} ${file}`).sort(),
  );
});
