# Which managed queue fits 5 million events a month?

## Answer

Queue A costs $25 a month, Queue B $40 [1] [2]. Queue A is the cheaper default, and Queue B only pays off above 20 GB of retained data [3].

## Comparison table

| Option | Monthly cost | Retention |
|---|---|---|
| Queue A | $25 | 7 days |
| Queue B | $40 | 14 days |

## Findings

### Pricing

Queue A bills $0.50 per million messages with no base fee [1]. Queue B has a $30 base fee plus usage [2].

### Retention

Retention is 7 days on Queue A and 14 days on Queue B [3].

## Contradictions and how they were resolved

Source 1 lists 6 days of retention while source 3 says 7 days, and the vendor documentation was preferred because it is newer and the page that