// Grab HTML elements we will read or update
const messageBox = document.getElementById("message-box");
const statusText = document.getElementById("status-text");
const problemCard = document.getElementById("problem-card");
const problemTitle = document.getElementById("problem-title");
const problemDifficulty = document.getElementById("problem-difficulty");
const toggleTopicsBtn = document.getElementById("toggle-topics-btn");
const saveBtn = document.getElementById("save-btn");
const topicsList = document.getElementById("topics-list");
const savedSummary = document.getElementById("saved-summary");
const savedEmpty = document.getElementById("saved-empty");
const savedList = document.getElementById("saved-list");

// Stores the problem currently shown in the popup
let currentProblem = null;

// Pulls the problem slug (like "two-sum") out of a LeetCode problem URL.
// Returns null if the URL is not a LeetCode problem page.
function getProblemSlug(url) {
  if (!url) {
    return null;
  }

  try {
    const parsed = new URL(url);

    // Only accept leetcode.com URLs
    if (
      parsed.hostname !== "leetcode.com" &&
      parsed.hostname !== "www.leetcode.com"
    ) {
      return null;
    }

    // Look for "/problems/<slug>" at the start of the path
    const match = parsed.pathname.match(/^\/problems\/([^/]+)/);
    return match ? match[1] : null;
  } catch (error) {
    return null;
  }
}

// Shows a status, loading, or error message (and hides the problem card)
function showStatus(message, isError = false) {
  messageBox.hidden = false;
  problemCard.hidden = true;
  statusText.textContent = message;
  statusText.className = isError ? "error" : "";
}

// Calls LeetCode's unofficial GraphQL endpoint to get problem details
async function fetchProblem(slug) {
  const query = `
    query getQuestion($titleSlug: String!) {
      question(titleSlug: $titleSlug) {
        title
        difficulty
        topicTags {
          name
        }
      }
    }
  `;

  let response;
  try {
    response = await fetch("https://leetcode.com/graphql", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: query,
        variables: { titleSlug: slug }
      })
    });
  } catch (error) {
    throw new Error("Could not reach LeetCode. Check your internet connection.");
  }

  // Handle HTTP errors like 403 (blocked), 429 (too many requests), or 500
  if (!response.ok) {
    throw new Error(`LeetCode returned an error (HTTP ${response.status}).`);
  }

  let result;
  try {
    result = await response.json();
  } catch (error) {
    throw new Error("LeetCode sent an unexpected response format.");
  }

  // Handle GraphQL-level errors if LeetCode rejects or changes the query
  if (result.errors && result.errors.length > 0) {
    throw new Error("LeetCode could not load this problem right now.");
  }

  const question = result.data && result.data.question;
  if (!question) {
    throw new Error("Problem data not found. Check the URL or try again.");
  }

  return {
    slug: slug,
    title: question.title,
    difficulty: question.difficulty,
    topics: question.topicTags.map((tag) => tag.name),
    url: `https://leetcode.com/problems/${slug}/`
  };
}

// Reads the saved questions array from Chrome's local storage
async function getSavedProblems() {
  const data = await chrome.storage.local.get({ savedProblems: [] });
  return data.savedProblems;
}

// Saves a problem to Chrome's local storage (skips duplicates)
async function saveProblem(problem) {
  const saved = await getSavedProblems();
  const alreadySaved = saved.some((item) => item.slug === problem.slug);

  if (!alreadySaved) {
    saved.push(problem);
    await chrome.storage.local.set({ savedProblems: saved });
  }
}

// Removes a problem from Chrome's local storage by its slug
async function deleteProblem(slug) {
  const saved = await getSavedProblems();
  const updated = saved.filter((item) => item.slug !== slug);
  await chrome.storage.local.set({ savedProblems: updated });
}

// Updates the Save button text and state
function updateSaveButton(isSaved) {
  saveBtn.textContent = isSaved ? "Saved" : "Save";
  saveBtn.disabled = isSaved;
}

// Groups saved questions by topic (for example: Array -> [Two Sum, ...])
function groupByTopic(problems) {
  const groups = {};

  for (const problem of problems) {
    // If a problem has no topics, put it under "Other"
    const topics = problem.topics.length > 0 ? problem.topics : ["Other"];

    for (const topic of topics) {
      if (!groups[topic]) {
        groups[topic] = [];
      }
      groups[topic].push(problem);
    }
  }

  return groups;
}

// Displays all saved questions grouped under their topic names
async function renderSavedProblems() {
  const saved = await getSavedProblems();
  savedSummary.textContent = `Saved Questions (${saved.length})`;
  savedList.innerHTML = "";

  if (saved.length === 0) {
    savedEmpty.hidden = false;
    return;
  }

  savedEmpty.hidden = true;
  const groups = groupByTopic(saved);

  // Sort topic names alphabetically (Array, Hash Table, String, ...)
  const topicNames = Object.keys(groups).sort();

  for (const topic of topicNames) {
    const groupBox = document.createElement("div");
    groupBox.className = "topic-group";

    const heading = document.createElement("h3");
    heading.textContent = `${topic} (${groups[topic].length})`;
    groupBox.appendChild(heading);

    for (const problem of groups[topic]) {
      const row = document.createElement("div");
      row.className = "saved-item";

      const link = document.createElement("a");
      link.href = problem.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = problem.title;

      const badge = document.createElement("span");
      badge.className = `badge ${problem.difficulty.toLowerCase()}`;
      badge.textContent = problem.difficulty;

      // Small button to delete this question from storage and all topic groups
      const deleteBtn = document.createElement("button");
      deleteBtn.type = "button";
      deleteBtn.className = "delete-btn";
      deleteBtn.title = "Delete question";
      deleteBtn.setAttribute("aria-label", `Delete ${problem.title}`);
      deleteBtn.textContent = "×";

      deleteBtn.addEventListener("click", async () => {
        try {
          await deleteProblem(problem.slug);

          // If the deleted question is currently open, switch "Saved" back to "Save"
          if (currentProblem && currentProblem.slug === problem.slug) {
            updateSaveButton(false);
          }

          await renderSavedProblems();
        } catch (error) {
          showStatus("Could not delete this question. Please try again.", true);
        }
      });

      row.appendChild(link);
      row.appendChild(badge);
      row.appendChild(deleteBtn);
      groupBox.appendChild(row);
    }

    savedList.appendChild(groupBox);
  }
}

// Fills the problem card with the fetched data (topics stay hidden at first)
function renderProblem(problem) {
  messageBox.hidden = true;
  problemCard.hidden = false;

  problemTitle.textContent = problem.title;
  problemDifficulty.textContent = problem.difficulty;
  problemDifficulty.className = `badge ${problem.difficulty.toLowerCase()}`;

  // Clear old tags and build new topic tag pills
  topicsList.innerHTML = "";
  if (problem.topics.length === 0) {
    const empty = document.createElement("span");
    empty.className = "muted";
    empty.textContent = "No topics listed.";
    topicsList.appendChild(empty);
  } else {
    for (const topic of problem.topics) {
      const tag = document.createElement("span");
      tag.className = "topic-tag";
      tag.textContent = topic;
      topicsList.appendChild(tag);
    }
  }

  // Keep topics hidden so they aren't spoiled right away
  topicsList.hidden = true;
  toggleTopicsBtn.textContent = "Show topics";
}

// Show or hide the topic tags when the button is clicked
toggleTopicsBtn.addEventListener("click", () => {
  const isHidden = topicsList.hidden;
  topicsList.hidden = !isHidden;
  toggleTopicsBtn.textContent = isHidden ? "Hide topics" : "Show topics";
});

// Save the current problem when the Save button is clicked
saveBtn.addEventListener("click", async () => {
  if (!currentProblem) {
    return;
  }

  try {
    await saveProblem(currentProblem);
    updateSaveButton(true);
    await renderSavedProblems();
  } catch (error) {
    showStatus("Could not save this question. Please try again.", true);
  }
});

// Runs when the popup opens
async function init() {
  await renderSavedProblems();

  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const currentTab = tabs[0];
  const slug = getProblemSlug(currentTab ? currentTab.url : "");

  if (!slug) {
    showStatus("Open a LeetCode problem to see its details and topics.");
    return;
  }

  showStatus("Loading problem...");

  try {
    currentProblem = await fetchProblem(slug);
    renderProblem(currentProblem);

    // Check if this problem was already saved before
    const saved = await getSavedProblems();
    const isAlreadySaved = saved.some((item) => item.slug === currentProblem.slug);
    updateSaveButton(isAlreadySaved);
  } catch (error) {
    showStatus(error.message || "Something went wrong. Please try again.", true);
  }
}

init();
