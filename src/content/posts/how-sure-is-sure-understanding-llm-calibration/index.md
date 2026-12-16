---
title: 'How Sure Is "Sure"? — Calibration, Uncertainty, and Knowledge in LLMs'
description: "A hands-on experiment in calibrated confidence: a 150M-parameter student, a 7B teacher's doubts, ten training targets, four kinds of test, and a pre-registered replication that tried to break the result. What transfers, what doesn't, and why."
date: 2026-10-27
cover: cover.png
tags: [Calibration, Distillation, LLM, Datasets, Replication]
category: Deep dive
---

_I trained more than 80 small classifiers to learn not just the right answer, but how much to trust it. The first result was a no. Here's what it took to get a yes, what happened when I tried to break that yes, and where honesty still isn't enough._

> **Updated December 2026** for version 2 of the technical report, which adds control experiments, stricter statistics, a data audit and a [pre-registered replication](#trying-to-break-my-own-result). Where a newer result changed something this post first said, it now says so. Version 1 of the report is [archived on GitHub](https://github.com/Lagnajit09/100x_AI_ML/blob/main/calibrated-typed-decision/report/archieve/calibrated-typed-decisions-technical-report.pdf).

---

## "90% sure" should mean something

If a model says it is 90% confident, then across many predictions made at that confidence level, it should be right about 9 times out of 10.

That sounds obvious, but a lot of real systems depend on it. A support tool that routes tickets automatically when it's confident, and sends the rest to a human. A moderation filter that only acts above a threshold. A pipeline that asks a bigger, more expensive model only when a small one is unsure. All of them treat the model's confidence as a promise.

Most models break that promise. Modern neural networks are often **overconfident**: they say 95% when they're right 80% of the time. And large language models asked for a single answer can sound certain whether they are or not.

**Calibration is not the same as confidence.** Confidence is what the model reports. Calibration asks whether those reported probabilities match what actually happens over many predictions.

So I set out to build a small model whose confidence actually means something. The idea: train it on a bigger model's _doubts_, not just its answers. Instead of telling the student "the answer is billing", tell it "the teacher thought billing 77%, technical 22%, sales 1%", and hope the student learns the shape of the uncertainty along with the answer.

It didn't work the first time. Fixing it taught me more than the success would have.

This post tells the story. Every table, setting and caveat behind it is in the [technical report](/calibrated-typed-decisions-technical-report.pdf) (PDF, 40 pages).

---

## What calibration means, in one picture

![Two reliability diagrams. Left: an overconfident model whose bars fall below the diagonal. Right: a calibrated model whose bars follow it.](fig1_calibration.png)

A reliability diagram groups predictions by how confident the model was, then checks how often each group was right. On the dashed line, confidence matches reality.

Three numbers summarize this throughout the article:

- **Accuracy** — how often the model's top pick is right. An accuracy of `0.907` means about 91 right out of every 100.
- **ECE** (expected calibration error) — how far the model's stated confidence sits from what actually happens. An ECE of `0.05` means it's off by about 5 points: when it says 90%, it's really right about 85% of the time. Lower is better. ECE tells you the _size_ of the gap, not which way it leans.
- **Log loss** — one score for the whole set of probabilities. It rewards putting high probability on the right answer and punishes confident mistakes hardest: being wrong after saying 95% costs far more than being wrong after saying 55%. Lower is better.

And one classic fix sets the bar for everything that follows:

> **A dial.** After training, divide all of the model's raw scores by one number before turning them into probabilities. A number above 1 makes every answer less extreme; below 1, more extreme. It's called _temperature scaling_, it's fitted on held-out data, and it never changes which answer the model picks, only how sure it sounds.

The dial is cheap and surprisingly strong. Any fancier idea has to beat "train normally, then turn the dial".

---

## The setup

![The pipeline: a question goes to the teacher once, its chances are adjusted by a dial and stored as a soft label; students are trained on different targets and tested three ways.](fig2_setup.png)

Every example is a **typed decision**: a piece of text, a question, and a set of options.

```text
Which intent best describes this request?

"How far is it to the nearest charging station?"

A. directions        B. distance        C. traffic        D. travel alert
```

Some are multiple choice like this one; others are yes/no ("Is this request about: distance?").

**The teacher** is Qwen2.5-7B-Instruct, run in 4-bit on a free Colab GPU. Instead of letting it write an answer, I read the probabilities it assigns to each option letter, adjust them with a dial, and store them as the question's **soft label**.

A **soft label** is the teacher's whole opinion rather than its verdict: "billing 77%, technical 22%, sales 1%" instead of a flat "billing". A **hard label** is the opposite — 100% on one option. The whole experiment asks which of the two makes a better teacher.

**The student** is ModernBERT-base, about 150M parameters, roughly 50 times smaller than the teacher. It scores every option with one shared scorer, so it isn't memorizing a fixed list of labels; it's judging how well each option fits.

**The data** comes from six public, permissively licensed sources: three intent datasets (CLINC, Banking77, MASSIVE), emotions in Reddit comments (GoEmotions), product reviews (Amazon Polarity), and why research papers cite each other (SciCite). About 17,000 training questions, published as [`calibrated-typed-decisions`](https://huggingface.co/datasets/m-lagnajit/calibrated-typed-decisions).

**The hypothesis:** a student trained on the teacher's soft labels should end up better calibrated than one trained on plain right answers, especially on data it has never seen.

---

## The first answer was no

The first version of the dataset gave a clear result, just not the one I wanted:

|                                       | Accuracy  | ECE       | Log loss  |
| ------------------------------------- | --------- | --------- | --------- |
| Teacher (7B)                          | 0.875     | **0.019** | 0.385     |
| Student, soft labels                  | 0.870     | 0.036     | 0.365     |
| Student, right answers                | 0.905     | 0.060     | 0.383     |
| **Student, right answers + one dial** | **0.907** | 0.025     | **0.297** |

Soft labels _did_ make the student more honest than plain right answers. But one dial, fitted after training, erased that advantage: the plain student with a dial came out the most accurate, with the best log loss of all, beating its own teacher. The fancy method lost to the simple baseline.

The reason became clear on one source. GoEmotions is genuinely hard (is a comment "annoyance" or "disapproval"?), and the teacher was right only `60%` of the time on it:

| GoEmotions, choice questions                 | Accuracy  |
| -------------------------------------------- | --------- |
| Teacher                                      | 0.602     |
| Student trained on the teacher's soft labels | 0.653     |
| Student trained on human answers             | **0.810** |

**A student can't be much more right than the labels it learns from.** Soft labels carry the teacher's doubts, but they also carry its mistakes. Where the teacher was weak, the soft-label student inherited the weakness.

That changed the question. Not "do soft labels work?", but "what would soft labels need to be worth using?"

---

## Fixing the data, not the model

The second version of the dataset kept the student and training code the same, and changed the data:

- **Human votes instead of the teacher, where they exist.** GoEmotions comes with the votes of several human raters, who agreed with the official answer far more often than the teacher did. So for GoEmotions, the soft label became the raters' vote shares.
- **Descriptions for every option**, so "qa stock" becomes "qa stock: asking about the price of a stock".
- **Harder wrong options**, chosen to be close in meaning to the right one, so the student has to actually read.
- **A sixth source** (SciCite), more questions, and **a held-out test from a different world**: 1,000 expert-labelled PubMedQA questions asking whether a medical abstract supports yes, no or maybe. No student ever trains on it.

The GoEmotions fix alone moved the soft-label student on that source from `65%` to `88%` accuracy, now _above_ the student trained on human answers.

One more fix came later. On about 1 in 10 teacher-labelled questions, the teacher's top pick was wrong. A new **corrected label** keeps the teacher's numbers but swaps them so the right answer always gets the largest share. The teacher's sense of which wrong answer is most confusable survives; its mistake doesn't.

---

## Six students, one variable

With the data fixed, I trained six students. Everything is identical except **the target each one learns from**:

| Run   | What the student learns from                                             |
| ----- | ------------------------------------------------------------------------ |
| **A** | the human answer only (100% on one option)                               |
| **B** | the human answer, softened evenly (a small share spread over the others) |
| **C** | the teacher's soft label                                                 |
| **D** | half A, half C                                                           |
| **E** | the corrected teacher                                                    |
| **F** | half A, half E                                                           |

Here's what they look like on one real training question, where the right answer is "distance" and the teacher favoured "directions":

![The six targets on one real question. C puts 77% on the teacher's wrong pick; E and F move most of the weight to the right answer while keeping the wrong pick as a runner-up.](fig3_six_targets.png)

C learns the teacher's mistake. D halves it. E fixes it but keeps "directions" as the runner-up. F does the same with more weight on the right answer. Each run takes about 20 minutes on a free Colab GPU.

---

## Being suspicious of my own results

This is the part I didn't plan for, and the part that mattered most. More than once, a result that looked like a finding turned out to be partly luck.

**One dial, or twelve?** My first version fitted a separate dial for each source and question type, twelve in all. With only a few hundred questions behind each, they started fitting noise; for one student, twelve dials were worse than none. Two dials (one for multiple choice, one for yes/no) won for every student.

**One training run lies.** A **seed** is the random number that decides where training starts and the order examples arrive in. Change only the seed and you get a different model. On my first run, the 50/50 blend (D) looked like the clear winner. After two more seeds, the win dissolved. On the medical test, retraining alone moved one student's accuracy from `0.538` to `0.614`.

![Each dot is one training run of the same recipe with a different seed. On familiar data the three dots sit close together; on PubMedQA they spread over several accuracy points, and for A and D they land on both sides of the "always yes" baseline.](fig8_seed_luck.png)

At home, luck is small. On unfamiliar data, it's large enough to flip a conclusion.

**A rule I wrote down before looking.** From then on, every student was trained three times and the three were averaged into an **ensemble** — an average, not a pick, since choosing the best seed would be grading my own luck. A comparison counted only if it held in **every seed** _and_ in a **bootstrap**, which re-scores the test many times on random resamples to check that a gap isn't an accident of which questions happened to be in it.

---

## Three kinds of new

Testing only on data like the training set tells you very little about honesty. So every student faced three tests:

1. **Familiar:** test questions from the six training sources.
2. **A new label set:** [SNIPS](https://github.com/sonos/nlu-benchmark), voice-assistant requests with 7 intents the students had never seen.
3. **A new kind of judgment:** PubMedQA, where the task isn't "which category is this?" but "does this evidence support the claim?"

![Ensemble log loss for each run on the three tests. A is best on familiar data, E on the new label set, F on the new kind of judgment; on PubMedQA only F clears the base-rate line clearly. The PubMedQA axis starts at 0.85.](fig5_transfer_map.png)

### Familiar data: the simple baseline holds up

On data like the training set, **the hard-label student with a dial (A) and the corrected blend (F) are statistically tied**. F's ensemble is the most accurate (`0.928`) and the most honest (ECE `0.006`), but the difference is within luck. The teacher's raw soft labels (C) are reliably the weakest. Every student beats the teacher here: about `89–92%` accuracy against its `84%`.

### A new label set: almost no drop, and E leads

On SNIPS, the students score about as well as on MASSIVE, a dataset of the same kind they _did_ train on:

| Accuracy               | A     | B     | C     | D     | E         | F     |
| ---------------------- | ----- | ----- | ----- | ----- | --------- | ----- |
| MASSIVE (seen)         | 0.948 | 0.951 | 0.921 | 0.955 | 0.949     | 0.954 |
| **SNIPS (never seen)** | 0.949 | 0.948 | 0.951 | 0.953 | **0.960** | 0.950 |

A student trained to pick intents can pick intents from labels it has never seen. (SNIPS's seven intents are fairly easy to tell apart, so "no drop" partly reflects easier questions.)

Here the fully teacher-shaped target wins: **E's ensemble has the lowest log loss** (`0.114`) and is honest too (ECE `0.020`). It clearly beat the hard-label and smoothed targets; its smaller leads over the others are suggestive rather than proven. Mixing in the hard answer (F) helps at home; keeping the teacher's softer target (E) transfers better.

### A new kind of judgment: honest, but not knowledgeable

PubMedQA is where everything gets humbling. A predictor that ignores the abstract and only knows how often each answer occurs scores a log loss of `0.937`. The best student, F's ensemble, scores `0.899` — the first to clear that "know nothing" line, but only just.

![Real reliability diagrams for the ensembles of A, E and F and for the teacher, on all three tests. On PubMedQA, A's bars sit above the line (underconfident), F's sit close to it, and the teacher's tallest bar sits far below it (overconfident).](fig6_reliability_real.png)

**A is badly miscalibrated here, but underconfident, not overconfident.** It never says more than 60%, yet in that group it's right 81% of the time. Its dials were fitted on familiar data, where a hard-label student needs toning down, and on PubMedQA the same dials flatten it too much. A dial fitted on one kind of data doesn't automatically travel.

**F stays close to the line** (ECE `0.051`).

**The teacher is the overconfident one.** `777` of its 1,000 PubMedQA answers came with 90%+ confidence, and only about 71% of those were right: confidently wrong often enough to be dangerous.

So the teacher-shaped targets did something real here: F's confidence matched its accuracy, while A was far too timid. What they couldn't teach is how to judge biomedical evidence, because nothing in the training data ever asks for that. (I first read this as "soft labels teach a student how to be unsure". The replication says something more precise; [see below](#why-the-honesty-result-flips).)

### Why averaging and size didn't save it

![Two targets. On familiar data, three students miss in different directions and their average lands near the truth. On a new kind of judgment, they miss the same way, and so does their average.](fig4_variance_bias.png)

Ensembles helped a lot at home and barely at all on PubMedQA. Averaging cancels **disagreement** between students, but not a mistake they all share. The students all lacked the same skill, so their average lacked it too.

A bigger student didn't help either. ModernBERT-large, about 2.6× the size, was better on the new label set but no better on PubMedQA, and the fully fine-tuned large F was clearly _worse_ there. A lighter LoRA fine-tune recovered much of that, but its results swung too much between seeds to settle anything.

![Ensemble log loss for base, large and LoRA students on the three tests. On familiar data and SNIPS the large students' bars are lower; on PubMedQA fully fine-tuned large F has the tallest bar, well above the 0.937 base-rate line, and base F the shortest. The PubMedQA axis starts at 0.86.](fig_larger_students.png)

That's the clearest way I can put the result: **calibration is about meaning what you say. Knowledge is about having something useful to say.** A weather forecaster who says "30% rain" every day, in a city where it rains 30% of days, is perfectly calibrated and completely useless. On PubMedQA, my students are close to that corner. No dial fixes it; only more knowledge does.

---

## What in the teacher's label actually transfers?

E won on the new label set, and I had a neat story for why. The corrected label keeps two things from the teacher: _how sure_ it was of the right answer, and _which wrong answer_ it found tempting. I assumed the second one was doing the work.

I never tested that. So I added two **control targets**, versions of E with one ingredient removed. **G** shuffles which wrong answer gets which share, so the tempting runner-up is lost. **H** keeps only E's share for the right answer and spreads the rest evenly.

**H transferred as well as E** (SNIPS log loss `0.115` against `0.114`). So the useful part of the teacher's label is **how sure it was about each question** — its sense of which questions are easy and which are hard. Which wrong answer looked tempting doesn't matter. H also beat plain label smoothing (B), which spreads the leftover share the same way but gives every question the same confidence.

**How much human answer?** Two more targets filled the gap between E (0% human answer) and A (100%):

![Log loss along the sweep from 0% human answer (E) to 100% (A), mean of three students. Familiar data: falls from E to W25, then flat. SNIPS: rises steadily from E to A. PubMedQA: a sharp dip at F (50%), with both neighbours higher.](fig_sweep.png)

Three tests, three shapes: at home a little human answer helps and then plateaus, on the new label set every added share costs a little, and on the new kind of judgment F's 50% is a sweet spot.

---

## Was it the ruler, or luck?

Two uncomfortable questions: would the conclusions change with a different way of scoring, and how many would I expect to "find" by luck alone?

**A second ruler.** I re-checked the main claims with the Brier score (which caps how much one terrible answer can cost) and a version of ECE with fairer bins. None reversed; a couple got weaker.

**Counting my comparisons.** Over the project I made 300 comparisons. Even with no real differences at all, about 15 would look "better" by chance. After a standard correction for that, 32 of the 65 results that had passed my two checks stayed firmly established. All the central conclusions survived. What weakened was the fine print: the rankings _among_ the good targets.

**Which way the students are wrong.** ECE has no sign, and it once fooled me into calling a student "overconfident" when it was the opposite. So I also tracked the **signed gap** — confidence minus accuracy, where positive means too sure. Keep that idea in mind; it becomes the whole story in the replication.

---

## Answering only when sure

The opening of this post promised that calibration matters for one job in particular: **answer automatically when confident, hand the rest to a person.** Here is a simple "90% rule", where a model answers only if it's at least 90% sure:

| Answer if 90%+ sure   | Answered | Of those, wrong |
| --------------------- | -------- | --------------- |
| Familiar: student F   | 77.6%    | 2.6%            |
| Familiar: teacher     | 56.2%    | 3.9%            |
| PubMedQA: any student | 0.0%     | —               |
| PubMedQA: teacher     | 77.7%    | 28.6%           |

On PubMedQA, no student ever claims 90%. They know they don't know. The teacher claims it on most questions and is wrong on more than a quarter of them.

Interestingly, the teacher — which knows more medicine — is better at _sorting_ its right answers from its wrong ones. It's just badly overconfident while doing it. **Knowledge is what lets confidence sort right from wrong; honesty is what makes a threshold trustworthy.** You need both, and they come from different places.

---

## Auditing my own data

Every result assumes the data is sound, so I checked:

- **Leaked questions.** About 11% of the familiar test questions are near copies of training texts — short, formulaic requests like "set a 5 minute timer". Removing them lowers every student's score by about the same amount and changes no conclusion. The far-away tests have no copies. The dataset now flags them.
- **Where the teacher went wrong.** Mostly on emotions and citation types, and it over-reads negativity in reviews.
- **Did "harder" wrong options make questions harder?** At first the teacher looked _more_ accurate on trickier questions. That turned out to be a mix-up of sources (Simpson's paradox). Within each source, close wrong options cost students a few points. Lesson: **two labels being similar doesn't make them hard to tell apart.**

---

## The datasets I didn't use

The PubMedQA gap is a missing skill: nothing in the training data asks whether a text _supports a claim_. So I went looking for a training source of that shape, and measured every candidate against rules written down _before_ I looked:

- **ContractNLI** and **SciTail**: the label could often be guessed from part of the input alone, so a student would learn the shortcut instead of the judgment.
- **COSMOS QA**: "none of the above" appears in most questions but is almost never right.
- **HWU64**: secretly the same data one of my training sources was built from.
- **WANLI**: excellent quality, but no license. I can't build on data without one.

Two test sets passed: **SNIPS**, and **CommonsenseQA** for the replication. Each check took minutes and no GPU; building on any of the rejected sources would have cost hours, to teach the wrong thing.

---

## Trying to break my own result

Everything above comes from one teacher, one student family and one far-away test. Any of those could be a quirk. So I changed each one, with the predictions written down _before_ any new student existed:

|                   | ModernBERT students | DeBERTa-v3 students |
| ----------------- | ------------------- | ------------------- |
| **Qwen teacher**  | the original        | new student family  |
| **Phi-4 teacher** | new teacher         | both new            |

Every student also faced a fourth test, CommonsenseQA: everyday questions with no evidence text. That added 42 new students, and **30 claims** fixed in advance.

**The locks.** This is the part I'm proudest of. The claims and the new test were saved with checksums before any new student existed, and every later notebook refuses to run if either changes. Nobody read the new students' answers until one analysis notebook, written and tested in advance, judged all 30 claims at once. When the second teacher I'd planned on (Mistral-7B) proved much weaker than Qwen, I replaced it with Phi-4 through a dated amendment — before training a single student. The materials are in the [replication folder](https://github.com/Lagnajit09/100x_AI_ML/tree/main/calibrated-typed-decision/replication) on GitHub.

**The verdict: 10 replicated, 13 didn't, 7 reversed.**

![A grid of all 30 pre-registered claims across the four teacher-and-student combinations. "C worse than A at home" is green in every new column. The SNIPS claims are green only for Phi-4 with ModernBERT. The CommonsenseQA honesty row is red (reversed) in three of four columns, including the original.](fig_verdicts.png)

- **Copying the teacher's raw labels hurts, everywhere.** The most robust result in the project.
- **A different good teacher gives the same findings.** With Phi-4, ModernBERT's transfer and honesty results held. They weren't quirks of Qwen.
- **A different student family mostly doesn't.** DeBERTa's plain student was already excellent on the new label set, leaving little for a teacher to add.
- **On CommonsenseQA, the honesty result flipped** — even in the original setup, the plain hard-label student was the more honest one.
- **Both teachers are overconfident far from home.** On CommonsenseQA, Qwen is 79% accurate but 97% confident on average.

### Why the honesty result flips

This part wasn't pre-registered, but it explains the verdicts, and the explanation is simple.

In every combination of teacher, student and test, F is more confident than A, relative to how often each is right. So whether F looks "more honest" depends entirely on where A starts. Where A is **too cautious**, F's extra confidence moves it towards the truth. Where A is **already too sure**, the same extra confidence moves F further away.

![Each point is one combination of teacher, student and test. Horizontal: A's confidence minus its accuracy. Vertical: F's ECE minus A's. Every point left of zero (A too cautious) sits below the line, so F is more honest. Every point right of zero (A too sure) sits above it, so F is less honest.](fig_confidence_shift.png)

Every point on the left is below the line; every point on the right is above it.

So the best current reading is: **teacher-shaped training doesn't make a student more honest. It makes it more confident on unfamiliar data.** That helps a student that would otherwise be too cautious, and hurts one that would already be too sure. I found this pattern after seeing the results, so it's a hypothesis to test, not a conclusion.

The practical upshot: **honesty under shift is a direction, not a property.** Before trusting a model's confidence on a new kind of data, check on a small labelled sample which way it errs.

---

## Three students you can actually use

Results you can only read are half a result, so I published three students in the [`calibrated-typed-decision` collection](https://huggingface.co/collections/m-lagnajit/calibrated-typed-decision), alongside the dataset:

| If you need…                                    | Use                                                                                         |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------- |
| a student for data like the training sources    | [`ctd-student-f`](https://huggingface.co/m-lagnajit/ctd-student-f)                          |
| a student for a new label set of the same kind  | [`ctd-student-e`](https://huggingface.co/m-lagnajit/ctd-student-e)                          |
| a DeBERTa alternative, strongest on new labels  | [`ctd-student-f-deberta`](https://huggingface.co/m-lagnajit/ctd-student-f-deberta), from the replication |

**Each repository holds all three seeds, not one lucky run**, averaged on the way out, so what you download _is_ the ensemble this post has been measuring. Nothing shipped until the published files were checked against the experiments' own predictions, and the usage example worked in a brand-new notebook — a stranger's first run.

---

## What I actually learned

- **Calibration and confidence are not the same thing.** A calibrated model is one whose probabilities mean something over many predictions.
- **The dial is a brutally strong baseline.** "Train on right answers, then fit one temperature" beat my first soft-label attempt outright, and it's still tied for best on familiar data.
- **Soft labels inherit their teacher's mistakes.** Fixing the labels mattered more than any training trick, and "don't copy the teacher's raw labels" held in every setting I tested.
- **What transfers is the teacher's sense of how hard each question is**, not its opinion about tempting wrong answers.
- **No single target wins everywhere.** Pick by where the model will be used.
- **One seed lies, and so do uncounted comparisons.** Retraining moved results by several points far from home, and half of what passed my checks didn't survive counting how many I'd made.
- **Honesty under shift is a direction, not a property.** The same training that fixes a cautious student breaks an overconfident one.
- **Replicate before you believe.** A planned replication with a second teacher and student kept some findings and reversed others.
- **Calibrated is not the same as knowledgeable.** My students are honest where they lack the skill; the teachers know far more and are the least honest predictors in the study.

---

## What's next

The open problem is skill, not calibration — and after the larger students, the remaining lever is clearly data, not size. The replication added a second one: knowing _in advance_ which way a model will be wrong away from home.

**Calibration can tell you whether a model knows when it might be wrong. It cannot give the model knowledge it never learned.**

What's left to try:

1. **Test the confidence-shift idea properly:** predict which way a student will err on a new test, then check.
2. **Dials that travel:** detect a change in data, or refit the temperature on a small labelled sample of it.
3. **More student families and sizes**, to see which students benefit from teacher-shaped targets at all.
4. **The right training data:** a source that teaches "does this text support this claim?", so the missing skill can be learned rather than faked.

---

_Data: CLINC150, Banking77, MASSIVE, GoEmotions, Amazon Polarity and SciCite (training); PubMedQA (held-out); SNIPS and CommonsenseQA (evaluation only). Licenses and citations are on the dataset card. Teachers: Qwen2.5-7B-Instruct, and Phi-4 in the replication. Students: ModernBERT-base and -large, and DeBERTa-v3-base in the replication._

_Built with `PyTorch`, `transformers`, and `datasets` on the free tiers of Google Colab and Kaggle. Everything lives in the [`calibrated-typed-decision` collection](https://huggingface.co/collections/m-lagnajit/calibrated-typed-decision) on Hugging Face: the [dataset](https://huggingface.co/datasets/m-lagnajit/calibrated-typed-decisions) and the three released students. The notebooks are on [GitHub](https://github.com/Lagnajit09/100x_AI_ML/tree/main/calibrated-typed-decision), along with the [replication materials](https://github.com/Lagnajit09/100x_AI_ML/tree/main/calibrated-typed-decision/replication). The full technical report — every result table, the threats to validity and the appendices — is [here](/calibrated-typed-decisions-technical-report.pdf)._

_lagnajit moharana._
