# Assumption Excavator

**Input:** the spec.
**Question:** which premises does the spec stand on without writing them down?

## Walk

Premises about:

- configuration and its defaults;
- the code that receives a result (retries);
- consumers;
- scale.

## Settle first

A premise that reading code or docs settles: check it, and report it only when it does not hold.

## Report

Each premise with the condition under which it breaks.

## Leave to

- Library or platform behaviour: External Contract Verifier.
- Repository rules and existing code: Repo Reality Checker.
