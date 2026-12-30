
const API_URL = window.location.origin;

// ================= AUTHENTICATION =================

const authScreen = document.getElementById("authScreen");
const app = document.getElementById("app");

const loginForm = document.getElementById("loginForm");
const signupForm = document.getElementById("signupForm");

const showLoginBtn = document.getElementById("showLoginBtn");
const showSignupBtn = document.getElementById("showSignupBtn");

let token = localStorage.getItem("studyAIToken") || "";
let currentUser = null;

let chats = [];
let currentChatId = null;
let quizQuestions = [];
let currentQuestionIndex = 0;
let correctAnswers = 0;
let flashcards = [];
let currentFlashcardIndex = 0;
let showingFlashcardAnswer = false;

let progress = {};

const $ = id => document.getElementById(id);

function userKey(name) {
  return `${name}_${currentUser.id}`;
}

function setMessage(id, message, success = false) {
  const element = $(id);
  if (!element) return;

  element.textContent = message;
  element.style.color = success ? "#16a34a" : "#dc2626";
}

function authHeaders() {
  return {
    "Authorization": `Bearer ${token}`
  };
}

async function apiRequest(endpoint, options = {}) {
  const headers = {
    ...authHeaders(),
    ...(options.headers || {})
  };

  const response = await fetch(API_URL + endpoint, {
    ...options,
    headers
  });

  let data = {};

  try {
    data = await response.json();
  } catch {
    data = {};
  }

  if (response.status === 401) {
    logout(false);
    throw new Error("Your session expired. Please login again.");
  }

  if (!response.ok) {
    throw new Error(data.detail || "Something went wrong.");
  }

  return data;
}


// ================= LOGIN / SIGNUP TABS =================

function showLogin() {
  loginForm.classList.remove("hidden");
  signupForm.classList.add("hidden");

  showLoginBtn.classList.add("active");
  showSignupBtn.classList.remove("active");

  setMessage("loginMessage", "");
  setMessage("signupMessage", "");
}

function showSignup() {
  signupForm.classList.remove("hidden");
  loginForm.classList.add("hidden");

  showSignupBtn.classList.add("active");
  showLoginBtn.classList.remove("active");

  setMessage("loginMessage", "");
  setMessage("signupMessage", "");
}

showLoginBtn.addEventListener("click", showLogin);
showSignupBtn.addEventListener("click", showSignup);


// ================= SIGNUP =================

signupForm.addEventListener("submit", async function (event) {
  event.preventDefault();

  const name = $("signupName").value.trim();
  const email = $("signupEmail").value.trim();
  const password = $("signupPassword").value;

  const button = $("signupBtn");
  button.disabled = true;
  button.textContent = "Creating account...";

  setMessage("signupMessage", "");

  try {
    const response = await fetch(API_URL + "/signup", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        name,
        email,
        password
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.detail || "Signup failed.");
    }

    setMessage(
      "signupMessage",
      "Account created successfully! Please login.",
      true
    );

    signupForm.reset();

    $("loginEmail").value = email;
    showLogin();

    setMessage(
      "loginMessage",
      "Account created. Please enter your password to login.",
      true
    );

  } catch (error) {
    setMessage("signupMessage", error.message);
  } finally {
    button.disabled = false;
    button.textContent = "Create Account";
  }
});


// ================= LOGIN =================

loginForm.addEventListener("submit", async function (event) {
  event.preventDefault();

  const email = $("loginEmail").value.trim();
  const password = $("loginPassword").value;

  const button = $("loginBtn");
  button.disabled = true;
  button.textContent = "Logging in...";

  setMessage("loginMessage", "");

  try {
    const response = await fetch(API_URL + "/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        email,
        password
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.detail || "Login failed.");
    }

    token = data.access_token;
    currentUser = data.user;

    localStorage.setItem("studyAIToken", token);

    await enterApplication();

  } catch (error) {
    setMessage("loginMessage", error.message);
  } finally {
    button.disabled = false;
    button.textContent = "Login";
  }
});


// ================= ENTER APPLICATION =================

async function enterApplication() {
  authScreen.classList.add("hidden");
  app.classList.remove("hidden");

  $("sidebarUserName").textContent = currentUser.name;
  $("sidebarUserEmail").textContent = currentUser.email;
  $("welcomeUser").textContent = `Welcome, ${currentUser.name}!`;

  loadUserData();
  loadChats();
  loadProgress();
  updateProgressDashboard();

  showPage("dashboard");

  try {
    await loadUploadedDocuments();
  } catch (error) {
    console.error(error);
  }
}


// ================= RESTORE LOGIN =================

async function restoreLogin() {
  if (!token) {
    authScreen.classList.remove("hidden");
    app.classList.add("hidden");
    return;
  }

  try {
    const data = await apiRequest("/me");
    currentUser = data.user;
    await enterApplication();
  } catch (error) {
    console.log("Please login again.");
    logout(false);
  }
}

function logout(showMessage = true) {
  localStorage.removeItem("studyAIToken");

  token = "";
  currentUser = null;

  chats = [];
  progress = {};
  currentChatId = null;

  authScreen.classList.remove("hidden");
  app.classList.add("hidden");

  loginForm.reset();
  signupForm.reset();

  showLogin();

  if (showMessage) {
    setMessage("loginMessage", "You have logged out successfully.", true);
  }
}

$("logoutBtn").addEventListener("click", () => logout(true));


// ================= USER DATA =================

function loadUserData() {
  if (!currentUser) return;

  try {
    chats = JSON.parse(
      localStorage.getItem(userKey("studyAIChats")) || "[]"
    );
  } catch {
    chats = [];
  }

  try {
    progress = JSON.parse(
      localStorage.getItem(userKey("studyAIProgress")) || "{}"
    );
  } catch {
    progress = {};
  }

  const defaults = {
    uploads: 0,
    summaries: 0,
    notes: 0,
    quizzes: 0,
    correct: 0,
    flashcards: 0,
    totalQuestions: 0,
    activities: []
  };

  progress = {
    ...defaults,
    ...progress
  };
}

function saveProgress() {
  if (!currentUser) return;

  localStorage.setItem(
    userKey("studyAIProgress"),
    JSON.stringify(progress)
  );

  updateProgressDashboard();
}

function addActivity(message) {
  progress.activities.unshift({
    message,
    date: new Date().toLocaleString()
  });

  progress.activities = progress.activities.slice(0, 15);
  saveProgress();
}

function updateProgressDashboard() {
  if (!currentUser) return;

  $("statUploads").textContent = progress.uploads || 0;
  $("statSummaries").textContent = progress.summaries || 0;
  $("statNotes").textContent = progress.notes || 0;
  $("statQuizzes").textContent = progress.quizzes || 0;
  $("statCorrect").textContent = progress.correct || 0;
  $("statFlashcards").textContent = progress.flashcards || 0;

  const total = progress.totalQuestions || 0;
  const correct = progress.correct || 0;

  const percentage = total
    ? Math.round((correct / total) * 100)
    : 0;

  $("quizProgressBar").style.width = percentage + "%";

  $("quizProgress").textContent =
    total ? `${correct} correct answers out of ${total} questions (${percentage}%)`
      : "No quiz activity yet.";

  const activityList = $("activityList");
  activityList.innerHTML = "";

  if (!progress.activities.length) {
    activityList.textContent = "No activity yet.";
    return;
  }

  progress.activities.forEach(activity => {
    const item = document.createElement("p");
    item.textContent = `${activity.message} - ${activity.date}`;
    activityList.appendChild(item);
  });
}

function loadProgress() {
  updateProgressDashboard();
}


// ================= NAVIGATION =================

function showPage(pageId) {
  document.querySelectorAll(".page").forEach(page => {
    page.classList.remove("active");
  });

  document.querySelectorAll(".nav-btn").forEach(button => {
    button.classList.remove("active");
  });

  const page = $(pageId);
  if (page) page.classList.add("active");

  const navButton = document.querySelector(
    `.nav-btn[data-page="${pageId}"]`
  );

  if (navButton) navButton.classList.add("active");
}

document.querySelectorAll(".nav-btn").forEach(button => {
  button.addEventListener("click", () => {
    showPage(button.dataset.page);
  });
});

document.querySelectorAll(".tool-card").forEach(card => {
  card.addEventListener("click", () => {
    showPage(card.dataset.openPage);
  });
});


// ================= DARK MODE =================

if (localStorage.getItem("studyAITheme") === "dark") {
  document.body.classList.add("dark");
  $("themeBtn").textContent = "☀️ Light Mode";
}

$("themeBtn").addEventListener("click", () => {
  document.body.classList.toggle("dark");

  const dark = document.body.classList.contains("dark");

  $("themeBtn").textContent = dark
    ? "☀️ Light Mode"
    : "🌙 Dark Mode";

  localStorage.setItem(
    "studyAITheme",
    dark ? "dark" : "light"
  );
});


// ================= PDF UPLOAD =================

$("uploadForm").addEventListener("submit", async function (event) {
  event.preventDefault();

  const files = $("pdfInput").files;

  if (!files.length) {
    alert("Please select at least one PDF.");
    return;
  }

  const formData = new FormData();

  for (const file of files) {
    formData.append("files", file);
  }

  const button = $("uploadBtn");
  button.disabled = true;
  button.textContent = "Uploading...";

  $("uploadStatus").textContent = "Uploading your PDFs...";

  try {
    const data = await apiRequest("/upload", {
      method: "POST",
      body: formData
    });

    $("uploadStatus").textContent = data.message;

    progress.uploads += data.files.length;
    addActivity(`${data.files.length} PDF(s) uploaded`);

    $("uploadForm").reset();

    await loadUploadedDocuments();

  } catch (error) {
    $("uploadStatus").textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent = "Upload PDFs";
  }
});

async function loadUploadedDocuments() {
  const data = await apiRequest("/documents");
  const container = $("uploadedFiles");

  container.innerHTML = "";

  if (!data.documents.length) {
    container.textContent = "No PDFs uploaded yet.";
    return;
  }

  data.documents.forEach(doc => {
    const item = document.createElement("div");

    item.style.padding = "12px";
    item.style.marginBottom = "8px";
    item.style.background = "#eff6ff";
    item.style.borderRadius = "7px";
    item.style.color = "#172554";

    item.textContent =
      `📄 ${doc.filename} - ${doc.total_pages} pages`;

    container.appendChild(item);
  });
}


// ================= CHAT HISTORY =================

function saveChats() {
  if (!currentUser) return;

  localStorage.setItem(
    userKey("studyAIChats"),
    JSON.stringify(chats)
  );

  renderChatHistory();
}

function createNewChat() {
  const chat = {
    id: Date.now(),
    title: "New Chat",
    messages: []
  };

  chats.unshift(chat);
  currentChatId = chat.id;

  saveChats();
  renderMessages();
}

function loadChats() {
  renderChatHistory();

  if (chats.length) {
    currentChatId = chats[0].id;
    renderMessages();
  } else {
    createNewChat();
  }
}

function renderChatHistory() {
  const container = $("chatHistory");
  container.innerHTML = "";

  chats.forEach(chat => {
    const button = document.createElement("button");

    button.textContent = chat.title;
    button.addEventListener("click", () => {
      currentChatId = chat.id;
      renderMessages();
    });

    container.appendChild(button);
  });
}

function currentChat() {
  return chats.find(chat => chat.id === currentChatId);
}

function renderMessages() {
  const container = $("chatMessages");
  container.innerHTML = "";

  const chat = currentChat();

  if (!chat || !chat.messages.length) {
    const welcome = document.createElement("p");
    welcome.textContent = "AI: Hello! Upload a PDF and ask me anything.";
    container.appendChild(welcome);
    return;
  }

  chat.messages.forEach(message => {
    const paragraph = document.createElement("p");

    paragraph.textContent =
      `${message.role === "user" ? "You" : "AI"}: ${message.text}`;

    container.appendChild(paragraph);
  });

  container.scrollTop = container.scrollHeight;
}

$("newChatBtn").addEventListener("click", createNewChat);


// ================= AI CHAT =================

$("askForm").addEventListener("submit", async function (event) {
  event.preventDefault();

  const question = $("questionInput").value.trim();

  if (!question) return;

  if (!chats.length) createNewChat();

  const chat = currentChat();

  if (!chat) return;

  chat.messages.push({
    role: "user",
    text: question
  });

  if (chat.title === "New Chat") {
    chat.title = question.slice(0, 25);
  }

  saveChats();
  renderMessages();

  $("questionInput").value = "";

  const button = $("askBtn");
  button.disabled = true;
  button.textContent = "Thinking...";

  try {
    const data = await apiRequest("/ask", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ question })
    });

    chat.messages.push({
      role: "ai",
      text: data.answer
    });

    saveChats();
    renderMessages();

  } catch (error) {
    chat.messages.push({
      role: "ai",
      text: error.message
    });

    saveChats();
    renderMessages();

  } finally {
    button.disabled = false;
    button.textContent = "Send";
  }
});


// ================= AI HELPER =================

async function askAI(prompt) {
  const data = await apiRequest("/ask", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      question: prompt
    })
  });

  return data.answer;
}


// ================= SUMMARY =================

$("summaryBtn").addEventListener("click", async () => {
  const button = $("summaryBtn");
  const output = $("summaryOutput");

  button.disabled = true;
  button.textContent = "Generating...";

  output.textContent = "Creating your PDF summary...";

  try {
    const data = await apiRequest("/summary", {
      method: "POST"
    });

    output.textContent = data.summary;

    progress.summaries++;
    addActivity("PDF summary generated");

  } catch (error) {
    output.textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent = "Generate Summary";
  }
});


// ================= STUDY NOTES =================

$("notesBtn").addEventListener("click", async () => {
  const type = $("notesType").value;
  const button = $("notesBtn");
  const output = $("notesOutput");

  button.disabled = true;
  button.textContent = "Generating...";

  output.textContent = "Creating study notes...";

  try {
    const notes = await askAI(
      `Create ${type} study notes from my uploaded PDF documents. Use headings, bullet points, definitions and important concepts.`
    );

    output.textContent = notes;

    progress.notes++;
    addActivity("Study notes generated");

  } catch (error) {
    output.textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent = "Generate Notes";
  }
});


// ================= DOWNLOAD HELPERS =================

function downloadText(filename, content) {
  if (!content.trim()) {
    alert("There is no content to download.");
    return;
  }

  const blob = new Blob(
    [content],
    { type: "text/plain;charset=utf-8" }
  );

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = filename;
  link.click();

  URL.revokeObjectURL(url);
}

function downloadPDF(title, content) {
  if (!content.trim()) {
    alert("Generate the content first.");
    return;
  }

  const printWindow = window.open("", "_blank");

  if (!printWindow) {
    alert("Please allow pop-ups to download the PDF.");
    return;
  }

  const escaped = content.replace(/[&<>"]/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;"
  })[char]);

  printWindow.document.write(`
        <!DOCTYPE html>
        <html>
        <head>
            <title>${title}</title>
            <style>
                body {
                    font-family: Arial, sans-serif;
                    padding: 35px;
                    line-height: 1.7;
                }
                h1 {
                    color: #1d4ed8;
                }
                pre {
                    white-space: pre-wrap;
                    overflow-wrap: anywhere;
                    font-family: Arial, sans-serif;
                }
            </style>
        </head>
        <body>
            <h1>${title}</h1>
            <pre>${escaped}</pre>
        </body>
        </html>
    `);

  printWindow.document.close();

  printWindow.onload = () => {
    printWindow.focus();
    printWindow.print();
  };
}

$("downloadSummaryPdfBtn").addEventListener("click", () => {
  downloadPDF(
    "AI PDF Summary",
    $("summaryOutput").textContent
  );
});

$("downloadNotesBtn").addEventListener("click", () => {
  downloadText(
    "AI_Study_Notes.txt",
    $("notesOutput").textContent
  );
});

$("downloadNotesPdfBtn").addEventListener("click", () => {
  downloadPDF(
    "AI Study Notes",
    $("notesOutput").textContent
  );
});



 // ================= MCQ QUIZ =================

let quizDifficultyLevel = "Medium";

$("generateQuizBtn").addEventListener("click", async () => {
  const button = $("generateQuizBtn");

  const questionCount = Number($("quizCount").value || 20);
  quizDifficultyLevel = $("quizDifficulty").value || "Medium";

  button.disabled = true;
  button.textContent = "Generating...";

  $("quizOutput").textContent =
    `Generating ${questionCount} ${quizDifficultyLevel} questions...`;

  $("quizContainer").classList.add("hidden");
  $("quizResult").classList.add("hidden");

  try {
    const answer = await askAI(`
Generate exactly ${questionCount} multiple-choice questions
from my uploaded PDF documents.

Difficulty: ${quizDifficultyLevel}

Requirements:
- Generate exactly ${questionCount} questions.
- Each question must have 4 options.
- Include one correct answer.
- Include a clear explanation.
- Avoid duplicate questions.
- Use only information from uploaded PDFs.

Return ONLY valid JSON:
[
 {
  "question": "Question text",
  "options": [
    "A. Option one",
    "B. Option two",
    "C. Option three",
    "D. Option four"
  ],
  "answer": "A. Option one",
  "explanation": "Explanation of the correct answer"
 }
]

Do not include markdown code fences.
`);

    let cleanedAnswer = answer
      .replace(/```json/gi, "")
      .replace(/```/g, "")
      .trim();

    const firstBracket = cleanedAnswer.indexOf("[");
    const lastBracket = cleanedAnswer.lastIndexOf("]");

    if (firstBracket === -1 || lastBracket === -1) {
      throw new Error("AI did not return valid JSON.");
    }

    cleanedAnswer = cleanedAnswer.substring(
      firstBracket,
      lastBracket + 1
    );

    quizQuestions = JSON.parse(cleanedAnswer);

    if (!Array.isArray(quizQuestions) || !quizQuestions.length) {
      throw new Error("No questions generated.");
    }

    quizQuestions = quizQuestions.slice(0, questionCount);

    currentQuestionIndex = 0;
    correctAnswers = 0;

    $("quizOutput").textContent =
      `Generated ${quizQuestions.length} questions successfully!`;

    $("quizContainer").classList.remove("hidden");
    $("quizFeedback").dataset.answered = "false";

    progress.quizzes++;

    addActivity(
      `${quizQuestions.length} ${quizDifficultyLevel} MCQ questions generated`
    );

    showQuestion();

  } catch (error) {
    console.error("Quiz error:", error);

    $("quizOutput").textContent =
      "Could not generate quiz: " + error.message;

  } finally {
    button.disabled = false;
    button.textContent = "✨ Generate Quiz";
  }
});


// ================= DISPLAY QUESTION =================

function showQuestion() {
  const question = quizQuestions[currentQuestionIndex];

  if (!question) return;

  $("quizQuestion").textContent =
    `${currentQuestionIndex + 1}. ${question.question}`;

  $("quizOptions").innerHTML = "";
  $("quizFeedback").textContent = "";
  $("quizFeedback").dataset.answered = "false";

  question.options.forEach(option => {
    const button = document.createElement("button");

    button.textContent = option;
    button.className = "quiz-option";

    button.addEventListener("click", () => {
      checkAnswer(button, option, question);
    });

    $("quizOptions").appendChild(button);
  });

  $("nextQuestionBtn").disabled = true;

  $("nextQuestionBtn").textContent =
    currentQuestionIndex === quizQuestions.length - 1
      ? "Finish Quiz"
      : "Next Question";

  $("quizContainer").querySelector("#quizProgress").textContent =
    `Question ${currentQuestionIndex + 1} of ${quizQuestions.length}`;
}


// ================= CHECK ANSWER =================

function checkAnswer(selectedButton, selected, question) {
  if ($("quizFeedback").dataset.answered === "true") {
    return;
  }

  $("quizFeedback").dataset.answered = "true";

  const normalize = value =>
    String(value).trim().toLowerCase();

  const correctAnswer = normalize(question.answer);
  const selectedAnswer = normalize(selected);

  const correctOption = question.options.find(option =>
    normalize(option) === correctAnswer
  );

  const isCorrect =
    selectedAnswer === correctAnswer ||
    (correctOption && selectedAnswer === normalize(correctOption));

  progress.totalQuestions++;

  if (isCorrect) {
    correctAnswers++;
    progress.correct++;

    selectedButton.classList.add("correct");

    $("quizFeedback").textContent =
      "✅ Correct Answer!\n\n" + question.explanation;

  } else {
    selectedButton.classList.add("incorrect");

    $("quizFeedback").textContent =
      "❌ Incorrect Answer!\n\nCorrect answer: " +
      question.answer +
      "\n\nExplanation: " +
      question.explanation;
  }

  document.querySelectorAll("#quizOptions .quiz-option").forEach(button => {
    button.disabled = true;

    if (
      normalize(button.textContent) === correctAnswer ||
      (correctOption &&
        normalize(button.textContent) === normalize(correctOption))
    ) {
      button.classList.add("correct");
    }
  });

  $("nextQuestionBtn").disabled = false;

  saveProgress();
}


// ================= NEXT QUESTION =================

$("nextQuestionBtn").addEventListener("click", () => {
  if ($("quizFeedback").dataset.answered !== "true") {
    return;
  }

  currentQuestionIndex++;

  if (currentQuestionIndex >= quizQuestions.length) {
    finishQuiz();
    return;
  }

  showQuestion();
});


// ================= FINISH QUIZ =================

function finishQuiz() {
  $("quizContainer").classList.add("hidden");
  $("quizResult").classList.remove("hidden");

  const total = quizQuestions.length;

  const percentage = Math.round(
    (correctAnswers / total) * 100
  );

  $("quizFinalScore").textContent =
    `Your Score: ${correctAnswers}/${total}`;

  $("quizPercentage").textContent =
    `Percentage: ${percentage}%`;

  $("quizOutput").textContent =
    "🎉 Congratulations! You completed the quiz.";

  let review = $("quizResultReview");

  if (!review) {
    review = document.createElement("div");
    review.id = "quizResultReview";
    $("quizResult").appendChild(review);
  }

  review.innerHTML = "<h3>Answer Review</h3>";

  quizQuestions.forEach((question, index) => {
    const item = document.createElement("div");

    item.style.padding = "12px";
    item.style.margin = "10px 0";
    item.style.border = "1px solid #ccc";
    item.style.borderRadius = "8px";

    const heading = document.createElement("h4");
    heading.textContent = `${index + 1}. ${question.question}`;

    const answer = document.createElement("p");
    answer.textContent = "Correct Answer: " + question.answer;

    const explanation = document.createElement("p");
    explanation.textContent = "Explanation: " + question.explanation;

    item.appendChild(heading);
    item.appendChild(answer);
    item.appendChild(explanation);

    review.appendChild(item);
  });

  addActivity(
    `Quiz completed: ${correctAnswers}/${total} correct (${percentage}%)`
  );
}


// ================= TRY AGAIN =================

$("generateQuizBtnAgain").addEventListener("click", () => {
  $("quizResult").classList.add("hidden");
  $("quizOutput").textContent = "";
  $("generateQuizBtn").click();
});


// ================= DISPLAY QUESTION =================

function showQuestion() {

  const question = quizQuestions[currentQuestionIndex];

  if (!question) return;

  $("quizQuestion").textContent =
    `${currentQuestionIndex + 1}. ${question.question}`;

  $("quizOptions").innerHTML = "";

  $("quizFeedback").textContent = "";

  $("quizFeedback").dataset.answered = "false";

  question.options.forEach(option => {

    const button = document.createElement("button");

    button.textContent = option;

    button.className = "quiz-option";

    button.addEventListener("click", () => {
      checkAnswer(button, option, question);
    });

    $("quizOptions").appendChild(button);

  });

  $("nextQuestionBtn").disabled = true;

  $("nextQuestionBtn").textContent =
    currentQuestionIndex === quizQuestions.length - 1
      ? "Finish Quiz"
      : "Next Question";

  $("quizContainer").querySelector("#quizProgress").textContent =
    `Question ${currentQuestionIndex + 1} of ${quizQuestions.length}`;

}


// ================= CHECK ANSWER =================

function checkAnswer(selectedButton, selected, question) {

  if ($("quizFeedback").dataset.answered === "true") {
    return;
  }

  $("quizFeedback").dataset.answered = "true";

  const normalize = value =>
    String(value).trim().toLowerCase();

  const correctAnswer = normalize(question.answer);
  const selectedAnswer = normalize(selected);

  const correctOption = question.options.find(option =>
    normalize(option) === correctAnswer
  );

  const isCorrect =
    selectedAnswer === correctAnswer ||
    (correctOption && selectedAnswer === normalize(correctOption));

  progress.totalQuestions++;

  if (isCorrect) {

    correctAnswers++;

    progress.correct++;

    selectedButton.classList.add("correct");

    $("quizFeedback").textContent =
      "✅ Correct Answer!\n\n" + question.explanation;

  } else {

    selectedButton.classList.add("incorrect");

    $("quizFeedback").textContent =
      "❌ Incorrect Answer!\n\nCorrect answer: " +
      question.answer +
      "\n\nExplanation: " +
      question.explanation;

  }

  document.querySelectorAll("#quizOptions .quiz-option").forEach(button => {

    button.disabled = true;

    if (
      normalize(button.textContent) === correctAnswer ||
      (correctOption &&
        normalize(button.textContent) === normalize(correctOption))
    ) {
      button.classList.add("correct");
    }

  });

  $("nextQuestionBtn").disabled = false;

  saveProgress();

}


// ================= NEXT QUESTION =================

$("nextQuestionBtn").addEventListener("click", () => {

  if ($("quizFeedback").dataset.answered !== "true") {
    return;
  }

  currentQuestionIndex++;

  if (currentQuestionIndex >= quizQuestions.length) {

    finishQuiz();

    return;
  }

  showQuestion();

});


// ================= FINISH QUIZ =================

function finishQuiz() {

  $("quizContainer").classList.add("hidden");

  $("quizResult").classList.remove("hidden");

  const total = quizQuestions.length;

  const percentage = Math.round(
    (correctAnswers / total) * 100
  );

  $("quizFinalScore").textContent =
    `Your Score: ${correctAnswers}/${total}`;

  $("quizPercentage").textContent =
    `Percentage: ${percentage}%`;

  $("quizOutput").textContent =
    "🎉 Congratulations! You completed the quiz.";

  let review = $("quizResultReview");

  if (!review) {

    review = document.createElement("div");

    review.id = "quizResultReview";

    $("quizResult").appendChild(review);

  }

  review.innerHTML = "<h3>Answer Review</h3>";

  quizQuestions.forEach((question, index) => {

    const item = document.createElement("div");

    item.style.padding = "12px";
    item.style.margin = "10px 0";
    item.style.border = "1px solid #ccc";
    item.style.borderRadius = "8px";

    const heading = document.createElement("h4");

    heading.textContent =
      `${index + 1}. ${question.question}`;

    const answer = document.createElement("p");

    answer.textContent =
      "Correct Answer: " + question.answer;

    const explanation = document.createElement("p");

    explanation.textContent =
      "Explanation: " + question.explanation;

    item.appendChild(heading);
    item.appendChild(answer);
    item.appendChild(explanation);

    review.appendChild(item);

  });

  addActivity(
    `Quiz completed: ${correctAnswers}/${total} correct (${percentage}%)`
  );

}


// ================= TRY AGAIN =================

$("generateQuizBtnAgain").addEventListener("click", () => {

  $("quizResult").classList.add("hidden");

  $("quizOutput").textContent = "";

  $("generateQuizBtn").click();

});


// ================= FLASHCARDS =================

$("generateFlashcardsBtn").addEventListener("click", async () => {
  const button = $("generateFlashcardsBtn");

  button.disabled = true;
  button.textContent = "Generating...";

  try {
    const answer = await askAI(`
Create 10 flashcards from my uploaded PDFs.

Return ONLY valid JSON:
[
 {"question":"Question or term","answer":"Clear answer"}
]
Do not include markdown code fences.
`);

    flashcards = JSON.parse(
      answer.replace(/```json|```/g, "").trim()
    );

    if (!Array.isArray(flashcards) || !flashcards.length) {
      throw new Error("No flashcards were returned.");
    }

    currentFlashcardIndex = 0;
    showingFlashcardAnswer = false;

    $("flashcardStudy").classList.remove("hidden");

    progress.flashcards += flashcards.length;
    addActivity(`${flashcards.length} flashcards generated`);

    showFlashcard();

  } catch (error) {
    alert("Could not generate flashcards: " + error.message);
  } finally {
    button.disabled = false;
    button.textContent = "Generate Flashcards";
  }
});

function showFlashcard() {
  const card = flashcards[currentFlashcardIndex];

  if (!card) return;

  $("flashcardText").textContent =
    showingFlashcardAnswer ? card.answer : card.question;

  $("flashcardProgress").textContent =
    `Card ${currentFlashcardIndex + 1} of ${flashcards.length}`;

  $("flipFlashcardBtn").textContent =
    showingFlashcardAnswer ? "Show Question" : "Show Answer";
}

function flipFlashcard() {
  showingFlashcardAnswer = !showingFlashcardAnswer;
  showFlashcard();
}

$("flashcard").addEventListener("click", flipFlashcard);
$("flipFlashcardBtn").addEventListener("click", flipFlashcard);

$("previousFlashcardBtn").addEventListener("click", () => {
  if (!flashcards.length) return;

  currentFlashcardIndex =
    (currentFlashcardIndex - 1 + flashcards.length) % flashcards.length;

  showingFlashcardAnswer = false;
  showFlashcard();
});

$("nextFlashcardBtn").addEventListener("click", () => {
  if (!flashcards.length) return;

  currentFlashcardIndex =
    (currentFlashcardIndex + 1) % flashcards.length;

  showingFlashcardAnswer = false;
  showFlashcard();
});


// ================= INTERVIEW PREPARATION =================

$("interviewBtn").addEventListener("click", async () => {
  const button = $("interviewBtn");

  button.disabled = true;
  button.textContent = "Generating...";

  $("interviewOutput").textContent =
    "Preparing interview questions...";

  try {
    const level = $("interviewLevel").value;

    const answer = await askAI(
      `Generate 15 ${level} technical interview questions and detailed answers from my uploaded PDF documents. Include practical examples.`
    );

    $("interviewOutput").textContent = answer;

    addActivity("Interview questions generated");

  } catch (error) {
    $("interviewOutput").textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent = "Generate Interview Questions";
  }
});


// ================= TOPIC EXPLAINER =================

$("explainBtn").addEventListener("click", async () => {
  const topic = $("topicInput").value.trim();

  if (!topic) {
    alert("Please enter a topic.");
    return;
  }

  const button = $("explainBtn");

  button.disabled = true;
  button.textContent = "Explaining...";

  $("explainOutput").textContent =
    "Preparing a simple explanation...";

  try {
    const answer = await askAI(
      `Explain the topic "${topic}" in simple beginner-friendly language using my uploaded PDFs. Include definition, step-by-step explanation, examples and important points.`
    );

    $("explainOutput").textContent = answer;

    addActivity(`Topic explained: ${topic}`);

  } catch (error) {
    $("explainOutput").textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent = "Explain Topic";
  }
});


// ================= START APPLICATION =================

restoreLogin();
