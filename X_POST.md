# X post drafts

Not posted. Replace the links in angle brackets, attach the video or a screenshot of the finished swap, and check the handles of BNB Chain, Shielded Labs and Noir Wallet before tagging them. HackQuest needs the URL of the finished post.

## Main post

> BNB in. Shielded ZEC out.
>
> My entry for the BNB Chain Privacy Hackathon, built as an individual developer on top of ZEC Route: swap testnet BNB for ZEC that lands directly in the Zcash shielded pool. No custodian, and your Zcash address never leaves your browser.
>
> Try it: <demo link>

## Thread

**2**
> How it works: you lock BNB in a contract. A counterparty locks ZEC under the same hash. Your browser builds the zero-knowledge proof and shields the ZEC, which reveals the secret that releases the BNB. If it stops halfway, both sides can take their coins back.

**3**
> What stays hidden: your Zcash address and everything you do with the ZEC afterwards.
>
> What does not: the BNB wallet that paid, the amount, and that the two locks belong together.

**4**
> Need to prove a payment? Share its receipt. It opens that one payment and nothing else, and anyone can check it against both chains.

**5**
> ZEC Route itself has been live since Dec 6. The private route and its BNB Chain contract are the new hackathon work. Testnet only, unaudited, open code: <repository link>

**6**
> Proof from the public testnets, made through the page itself:
> BNB locked: <link>
> ZEC shielded: <link>
> BNB released: <link>
