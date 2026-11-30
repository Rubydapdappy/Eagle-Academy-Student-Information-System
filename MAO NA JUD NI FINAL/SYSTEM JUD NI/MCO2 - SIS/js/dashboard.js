
const profileToggle = document.getElementById("profileToggle");
const profileMenu = document.getElementById("profileMenu");

const pageHeading = document.getElementById("pageHeading");
const pageSubtitle = document.getElementById("pageSubtitle");

const overviewGrid = document.getElementById("overviewGrid");
const quickSection = document.getElementById("quickSection");
const announcementSection = document.getElementById("announcementSection");
const contentPanel = document.getElementById("contentPanel");

const pages = {
    Home: {
        title: "Welcome back, Student!",
        subtitle: "Here's your academic overview."
    },
    Courses: {
        title: "My Courses",
        subtitle: "View your enrolled courses and subjects."
    },
    Tuition: {
        title: "Tuition",
        subtitle: "Review your tuition balance and payment information."
    },
    Schedule: {
        title: "My Schedule",
        subtitle: "View your weekly class schedule."
    },
    Profile: {
        title: "My Profile",
        subtitle: "View your student information."
    }
};

/* PROFILE DROPDOWN */
profileToggle.addEventListener("click", function () {
    profileMenu.hidden = !profileMenu.hidden;
});

document.addEventListener("click", function (event) {
    if (
        !profileMenu.contains(event.target) &&
        !profileToggle.contains(event.target)
    ) {
        profileMenu.hidden = true;
    }
});

/* SIDEBAR AND QUICK ACCESS NAVIGATION */
function showPage(page) {
    if (!pages[page]) return;

    pageHeading.textContent = pages[page].title;
    pageSubtitle.textContent = pages[page].subtitle;

    const isHome = page === "Home";

    overviewGrid.hidden = !isHome;
    quickSection.hidden = !isHome;
    announcementSection.hidden = !isHome;
    contentPanel.hidden = isHome;

    if (!isHome) {
        const sectionContent = {
            Courses: "Your enrolled courses will appear here.",
            Tuition: "Your tuition balance and payment details will appear here.",
            Schedule: "Your class schedule will appear here.",
            Profile: "Your student information will appear here."
        };

        contentPanel.replaceChildren();

        const heading = document.createElement("h2");
        heading.textContent = page;

        const paragraph = document.createElement("p");
        paragraph.textContent = sectionContent[page];

        contentPanel.append(heading, paragraph);
    }

    document.querySelectorAll(".sidebar-nav .nav-item").forEach(function (item) {
        item.classList.toggle("active", item.dataset.page === page);
    });

    profileMenu.hidden = true;
}

document.querySelectorAll("[data-page]").forEach(function (button) {
    button.addEventListener("click", function () {
        showPage(button.dataset.page);
    });
});

/* LOGOUT */
function logout() {
    sessionStorage.removeItem("loggedIn");
    sessionStorage.removeItem("userEmail");
    sessionStorage.removeItem("studentName");

    window.location.href = "index.html";
}

document.getElementById("sidebarLogout").addEventListener("click", logout);
document.getElementById("menuLogout").addEventListener("click", logout);
