//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/day"
	"app.skyclerk.com/backend/library/duration"
	"app.skyclerk.com/backend/library/response"
	"app.skyclerk.com/backend/models"
)

// maxTotalsDays is the longest range of one call: a leap year.
const maxTotalsDays = 366

// timeTotalsReply is the sums of a range of days.
type timeTotalsReply struct {
	From    day.Day                `json:"from"`
	To      day.Day                `json:"to"`
	GroupBy string                 `json:"group_by"`
	Groups  []timeTotalsGroupReply `json:"groups"`
	Total   timeSumsReply          `json:"total"`
}

// timeTotalsGroupReply is the sums of one day, project, task, client or person. What it is not about is left out.
type timeTotalsGroupReply struct {
	Day     *day.Day            `json:"day,omitempty"`
	Project *models.TimeProject `json:"project,omitempty"`
	Client  *models.ClientRef   `json:"client,omitempty"`
	Task    *models.TimeTask    `json:"task,omitempty"`
	User    *models.UserRef     `json:"user,omitempty"`
	timeSumsReply
}

// timeSumsReply is the figures of some time. The part of a timer that runs now is not in them.
type timeSumsReply struct {
	Seconds         int64   `json:"seconds"`
	Hours           float64 `json:"hours"`
	RoundedSeconds  int64   `json:"rounded_seconds"`
	BillableSeconds int64   `json:"billable_seconds"`
	AmountCents     *int64  `json:"amount_cents"` // Null for a member
	Entries         int     `json:"entries"`
	IsRunning       bool    `json:"is_running"`
}

//
// GetTimeTotals adds up time, the caller's own unless they ask for more.
//
func (t *Controller) GetTimeTotals(c *gin.Context) {
	caller, ok := t.timeCaller(c)

	if !ok {
		return
	}

	filter, err := timeEntryFilter(c, caller, false)

	if err != nil {
		response.Fail(c, err)
		return
	}

	if filter.From.IsZero() || filter.To.IsZero() {
		response.Fail(c, apperr.BadInput(apperr.CodeInvalidParameter, "The from and to parameters are required."))
		return
	}

	if filter.From.DaysUntil(filter.To) >= maxTotalsDays {
		response.Fail(c, apperr.BadInput(apperr.CodeInvalidParameter, "The from and to parameters can span 366 days at most."))
		return
	}

	groupBy, err := choiceParameter(c, "group_by", models.GroupByDay,
		models.GroupByDay, models.GroupByProject, models.GroupByTask, models.GroupByClient, models.GroupByPerson)

	if err != nil {
		response.Fail(c, err)
		return
	}

	totals, err := t.db.GetTimeTotals(uint(c.MustGet("accountId").(int)), filter, groupBy)

	if err != nil {
		response.Fail(c, err)
		return
	}

	reply := timeTotalsReply{
		From:    filter.From,
		To:      filter.To,
		GroupBy: groupBy,
		Groups:  []timeTotalsGroupReply{},
		Total:   newTimeSumsReply(totals.Total, caller),
	}

	for _, group := range totals.Groups {
		reply.Groups = append(reply.Groups, timeTotalsGroupReply{
			Day:           group.Day,
			Project:       group.Project,
			Client:        group.Client,
			Task:          group.Task,
			User:          group.User,
			timeSumsReply: newTimeSumsReply(group.TimeSums, caller),
		})
	}

	c.JSON(http.StatusOK, reply)
}

// ------------------ Helper Functions --------------------- //

//
// newTimeSumsReply returns sums as this person may see them: a member never sees money.
//
func newTimeSumsReply(sums models.TimeSums, caller models.TimeCaller) timeSumsReply {
	reply := timeSumsReply{
		Seconds:         sums.Seconds,
		Hours:           duration.Hours(sums.Seconds),
		RoundedSeconds:  sums.RoundedSeconds,
		BillableSeconds: sums.BillableSeconds,
		Entries:         sums.Entries,
		IsRunning:       sums.IsRunning,
	}

	if caller.SeesEverybody() {
		reply.AmountCents = &sums.AmountCents
	}

	return reply
}

/* End File */
