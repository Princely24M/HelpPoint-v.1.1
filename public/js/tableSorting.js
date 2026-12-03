"use strict";

document.addEventListener("DOMContentLoaded", () => {
    const collator = new Intl.Collator(undefined, {
        numeric: true,
        sensitivity: "base"
    });

    document.querySelectorAll(".data-table").forEach(table => {
        const headers = table.querySelectorAll("thead th");

        headers.forEach((header, columnIndex) => {
            const label = header.textContent.trim();

            if (!label || label.toLowerCase() === "actions") {
                return;
            }

            const button = document.createElement("button");
            button.type = "button";
            button.className = "table-sort-button";
            button.textContent = label;
            button.setAttribute("aria-label", `Sort by ${label}`);
            header.replaceChildren(button);
            header.setAttribute("aria-sort", "none");

            button.addEventListener("click", () => {
                const direction = header.getAttribute("aria-sort") === "ascending"
                    ? "descending"
                    : "ascending";
                const tbody = table.tBodies[0];

                if (!tbody) {
                    return;
                }

                headers.forEach(otherHeader => {
                    if (otherHeader !== header) {
                        otherHeader.setAttribute("aria-sort", "none");
                    }
                });

                header.setAttribute("aria-sort", direction);

                const rows = Array.from(tbody.rows);
                rows.sort((left, right) => {
                    const leftValue =
                        left.cells[columnIndex]?.textContent.trim() || "";
                    const rightValue =
                        right.cells[columnIndex]?.textContent.trim() || "";
                    const leftNumber = Number(leftValue.replace(/,/g, ""));
                    const rightNumber = Number(rightValue.replace(/,/g, ""));

                    let result;

                    if (
                        leftValue &&
                        rightValue &&
                        Number.isFinite(leftNumber) &&
                        Number.isFinite(rightNumber)
                    ) {
                        result = leftNumber - rightNumber;
                    } else {
                        const leftDate = Date.parse(leftValue);
                        const rightDate = Date.parse(rightValue);

                        result = leftValue && rightValue &&
                            Number.isFinite(leftDate) &&
                            Number.isFinite(rightDate)
                            ? leftDate - rightDate
                            : collator.compare(leftValue, rightValue);
                    }

                    return direction === "ascending" ? result : -result;
                });

                tbody.append(...rows);
            });
        });
    });
});
